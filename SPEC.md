# SPEC.md: Vibe Vault Technical Specification (v0.2.0)

> This document summarizes the implemented architecture and contracts for **Vibe Vault v0.2.0**.
> For exact TypeScript interfaces and field-level contracts, treat [src/types.ts](file:///home/mrpark/Developer/vibe-vault/src/types.ts) as the single source of truth.

## 1. System Architecture & Deployment Model

Vibe Vault is a **local-first static PWA** built with React 19, TypeScript, Tailwind CSS v4, and Vite (`vite-plugin-pwa`). Production deployments on Cloudflare Pages serve only the static `dist/` bundle with security headers enforced by `public/_headers`.

```
[ Production: Static PWA (Cloudflare Pages, dist/) ]
   ├── UI (React 19 + Tailwind v4 + i18n: ko / en / ja / eu)
   ├── Local Persistence (IndexedDB via idb, AES-GCM-256 at-rest encryption)
   ├── Deterministic Client Engines (Parser, CSV Import, FX Fallback, Subscriptions, Forecast, Query)
   ├── Chrome Built-in AI (optional on-device Prompt API / LanguageModel)
   └── Browser BYOK ──────────────► Gemini API (gemini-3.8-flash / gemini-3.1-flash-lite)
          │
          ▼ [Optional local/self-hosted HTTP proxy: server.ts]
[ Local Express Server (server.ts + src/server/apiRouter.ts) ]
   ├── GET  /api/health
   ├── GET  /api/fx-rates & /api/fx-rates/:code
   ├── POST /api/parse
   ├── POST /api/parse-receipt
   ├── POST /api/parse-assets
   ├── POST /api/parse-asset-screenshot
   ├── POST /api/query-intent
   └── POST /api/validate-key
```

- `server.ts` and `src/server/*` are **local-only** (used by `npm run dev` / `npm start`) and are never bundled into the static client build.
- The local Express server enforces CSP, origin checks, legacy `/vibevault/api/` rewriting, an `8mb` JSON body limit, and per-IP rate limiting on AI POST endpoints.

---

## 2. Core Data Models (`src/types.ts`)

All shared domain types live in [src/types.ts](file:///home/mrpark/Developer/vibe-vault/src/types.ts). Key entities:

- **Ledger & Spaces**: `Transaction` (types: `INCOME`, `EXPENSE`, `TRANSFER`, `SETTLEMENT`; supports `spaceId`, `groupId`, `installment`, `fxRateAtEntry`, `refundOfId`, `isInternalTransfer`, `importHash`, soft-delete `deletedAt`, and `updatedAt`), `LedgerSpace`, `CategoryBudget`.
- **Assets & Liabilities**: `Asset` (payment/tag definitions: `CARD`, `BANK`, `CASH`, `OTHER`), `AssetAccount` (`BROKERAGE`, `BANK`, `CRYPTO`, `REAL_ESTATE`, `CASH`, `LIABILITY`, with optional `HoldingItem[]` and overdraft fields), `DebtItem` (`LOAN_PAYABLE`, `LOAN_RECEIVABLE`, `MORTGAGE`, `CREDIT_LINE`), plus suggestion models (`LoanSplitSuggestion`, `ReceivableRecoverySuggestion`, `AssetScreenshotMutation`).
- **Recurring & Insights**: `SubscriptionItem`, `CashflowForecastPoint`, `CashflowForecastSummary`, `FinancialQueryMetric`, `FinancialQueryParameters`, `FinancialQueryResult`.
- **Parsing & FX**: `ParsedReceiptData`, `ReceiptItem`, `FxRates` (`base: 'KRW'`, `source: 'frankfurter' | 'estimated'`, `stale`).
- **Backup & Offline Queue**: `EncryptedBackupPayload`, `UnencryptedBackupPayloadV2`, `VaultSnapshotV3`, `PendingScanItem`, `CryptoBackupErrorCode`.

---

## 3. Parsing & AI Pipeline

### 3.1 Tier 1: Deterministic Local Engine (`src/financialParser.ts`, `src/parser/*`)
- Runs offline with zero latency for Korean and multilingual amounts, dates, installments, categories, payers, and local query-intent parsing.
- Handles Korean financial units (`억`, `만`/`만원`, `천`/`천원`, `k`, `m`) and composite phrases (e.g., `4만 5천원` → `45000`).
- **CSV Import** (`src/parser/csvImport.ts`): Decodes UTF-8 or EUC-KR buffers, auto-maps multilingual headers (ko/en/ja), sanitizes descriptions, assigns `importHash`/`importBatchId`, and flags duplicates before import.

### 3.2 Optional On-Device AI (`src/ai/builtInAI.ts`)
- Auto-detects Chrome Built-in AI (`LanguageModel` / legacy `window.ai.languageModel`) when already `'available'`.
- Never initiates background model downloads without explicit user action.
- Enforces strict JSON validation and timeouts, falling back cleanly to the deterministic local engine.

### 3.3 Tier 2: Gemini Cloud Inference (`src/ai/*`, `src/server/geminiClient.ts`)
- **Models**: Client BYOK defaults to `gemini-3.8-flash` (`src/ai/aiRequest.ts`, `src/ai/geminiKeyManager.ts`); the local Express server prefers `gemini-3.1-flash-lite` with automated fallback to `gemini-3.8-flash` (`src/server/geminiClient.ts`). Key validation calls `gemini-3.1-flash-lite`.
- **Structured Outputs**: Enforced via strict schemas in `src/ai/prompts.ts` (`RECEIPT_SCHEMA`, `ASSET_SCREENSHOT_SCHEMA`, `TRANSACTION_PARSE_SCHEMA`, `SMART_ASSET_SCHEMA`, `QUERY_INTENT_SCHEMA`).
- **PII Sanitization**: `src/security/piiSanitizer.ts` (`anonymizeFinancialInput`) redacts sensitive identifiers before LLM calls and during CSV import.

---

## 4. Multi-Currency Engine (`src/fxRates.ts`)

- **Base Currency**: `KRW`.
- **Supported Currencies** (17): `KRW`, `USD`, `EUR`, `JPY`, `GBP`, `IDR`, `CNY`, `CAD`, `AUD`, `SGD`, `HKD`, `THB`, `VND`, `CHF`, `TWD`, `PHP`, `INR`.
- **Source & Caching**: Fetches daily ECB rates via the **Frankfurter API** (`source: 'frankfurter'`) with a 6-hour cache TTL, 60-second retry cooldown, and 3-day staleness threshold. Falls back to built-in `DEFAULT_FX_RATES` (`source: 'estimated'`) when unavailable.
- Transactions and asset accounts preserve original amounts/currencies alongside optional `fxRateAtEntry` / `convertedAmount`.

---

## 5. Multimodal OCR & Offline Scan Queue

- **Receipt & Asset Screenshot Parsing**: Supports both direct browser BYOK requests and local Express endpoints (`POST /api/parse-receipt`, `POST /api/parse-asset-screenshot`). Requests are validated (`isValidImageInput`, `src/security/imageSanitizer.ts`) and require cloud AI; local-only mode returns `503` on the proxy.
- **Offline Encrypted Queue**: Queued receipt images are stored AES-GCM-256 encrypted in the `pending_scans` IndexedDB object store (`PendingScanItem`).

---

## 6. Subscriptions, Forecasting & Conversational Query

All analytics run **client-side** (no `/api/subscriptions/detect` endpoint exists):

- **Subscription Detection** (`src/finance/subscriptionDetector.ts`): Maintains a synchronous in-memory cache hydrated from encrypted IndexedDB; detects recurring patterns and tracks `dDay`, `cycleDays`, and `isActive`.
- **Cashflow Forecasting** (`src/finance/cashflowForecast.ts`): Projects month-end balance, daily burn, upcoming subscription totals, and runway days.
- **Ask AI Vault** (`src/finance/queryEngine.ts`, `src/parser/queryIntent.ts`): Supports metrics such as `fx_gain_loss`, `category_sum`, `weekend_expense`, `total_expense`, `total_income`, `net_savings`, `merchant_expense`, and `general_financial`, using local intent parsing with optional AI intent extraction (`POST /api/query-intent` or BYOK).

---

## 7. Storage, Security & Backup Specification

### 7.1 IndexedDB (`src/storage/db.ts`)
- **Primary database**: `vibe-vault-db` (version `8`).
- **Object stores**: `transactions`, `assetAccounts`, `debts`, `spaces`, `vaultMetadata`, `pending_scans`.
- **Isolated keystore**: `vibe-vault-keystore` (store: `vault_keys`) holding the non-extractable device master key (`device_master_key_v1`).

### 7.2 At-Rest Encryption & Vault Auth (`src/security/vaultSecurity.ts`)
- Encrypts sensitive fields/records with **AES-GCM-256** (prefixed `__VBE256__:`).
- **Key derivation**: PBKDF2-SHA-256, 600,000 iterations for new local PIN token challenges (with 100,000-iteration read compatibility for legacy metadata; raw PIN is never stored).
- Supports configurable auto-lock (`timeoutMinutes`, `lockOnVisibilityHidden`), optional biometric wrap key metadata, and guest-mode wipe handlers that purge data and Service Worker caches.

### 7.3 Snapshots & Encrypted Backups (`src/storage/vaultSnapshot.ts`, `src/security/cryptoBackup.ts`)
- **Full Snapshot (`VaultSnapshotV3`)**: `version: '3.0'`, `format: 'vibe-backup-v3'`, covering `transactions`, `assetAccounts`, `debts`, `spaces`, `subscriptions`, `assets`, `activeCurrencies`, `categoryBudgets`, `cardReconcileOffsets`, and `preferences`. Supports both `merge` (deduplicated) and `overwrite` restore modes. Legacy `v2.0` (`vibe-backup-v2`) payloads remain supported.
- **Encrypted Envelope (`VVLT_V1`)**:
  - KDF: **PBKDF2-SHA-256**, `600,000` iterations (default and minimum), 16-byte random salt.
  - Cipher: **AES-GCM-256**, 12-byte IV, 128-bit auth tag.
  - Supports armored JSON (`EncryptedBackupPayload`) and binary envelope (`VVLT_V1` + algorithm ID `0x01` + 4-byte iteration count + 16-byte salt + 12-byte IV) with fail-closed typed errors (`CryptoBackupErrorCode`).
- **Data Privacy**: All persistence is 100% client-side in the browser; no backend database or user account sync server exists in v0.2.0.
