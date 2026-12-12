/**
 * ============================================================================
 * SECURE GEMINI API KEY & BYOK (BRING YOUR OWN KEY) MANAGER
 * ============================================================================
 * 
 * Threat Model & Security Architecture:
 * 1. Zero Hardcoded / Bundled Secrets:
 *    - Never bundle or bake `VITE_GEMINI_API_KEY` into production client artifacts.
 *    - In static SPA deployments (e.g. Cloudflare Pages), the user brings their own key (BYOK).
 * 2. Authenticated Local Encryption:
 *    - Keys are stored with the vault's AES-GCM field encryption and are available
 *      to application code only after the vault has been unlocked.
 * 3. Sanitization & Zero Raw Injections:
 *    - Inputs are stripped of accidental leading/trailing whitespace and surrounding quotes.
 *    - Validation treats keys as opaque credentials.
 * 4. Zero Key Logging:
 *    - Key values are strictly redacted ([REDACTED_API_KEY]) before any error logging or UI presentation.
 * 5. Direct Cloudflare Pages Compatibility:
 *    - Implements direct REST invocation to `https://generativelanguage.googleapis.com`
 *      which complies with the strict Content Security Policy (CSP).
 */

import { SupportedCurrency } from '../types';
import type { TranslationKey } from '../locales';
import {
  decryptField,
  decryptFieldWithKey,
  encryptField,
  getDeviceMasterKey,
  isVaultLocked
} from '../security/vaultSecurity';

// Dedicated encrypted storage keys
export const ENCRYPTED_STORAGE_KEY = 'vibe_encrypted_gemini_api_key';
export const SECURE_STORAGE_KEY = 'vibe_gemini_api_key_secure_v1';
export const LEGACY_STORAGE_KEY = 'vibe_engine_config';

const LEGACY_SALT_SEED = 0x5a;

// In-Memory volatile cache (strictly purged upon vault lock)
let inMemoryApiKey: string | null = null;

export function getInMemoryApiKey(): string | null {
  return inMemoryApiKey;
}

export function setInMemoryApiKey(key: string | null): void {
  inMemoryApiKey = key ? sanitizeApiKey(key) : null;
}

export function clearInMemoryApiKey(): void {
  apiKeyWriteRevision++;
  inMemoryApiKey = null;
}

/**
 * Decrypts an encrypted or legacy-obfuscated Gemini API key string.
 */
export function decryptApiKey(cipher: string): string {
  if (!cipher) return '';
  if (cipher.startsWith('enc_v2:')) return decryptLegacyXorCipher(cipher);
  return deobfuscateString(cipher);
}

function decryptLegacyXorCipher(cipher: string): string {
  try {
    const parts = cipher.split(':');
    if (parts.length !== 3 || !/^[\da-f]{32}$/i.test(parts[1]) || !/^(?:[\da-f]{2})*$/i.test(parts[2])) {
      return '';
    }

    const ivBytes = new Uint8Array(parts[1].match(/.{2}/g)!.map(byte => parseInt(byte, 16)));
    const cipherBytes = new Uint8Array(parts[2].match(/.{2}/g)?.map(byte => parseInt(byte, 16)) || []);
    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i++) {
      const roundKey = ((LEGACY_SALT_SEED * (i + 1)) ^ ivBytes[i % ivBytes.length] ^ 0xa5) & 0xff;
      plainBytes[i] = cipherBytes[i] ^ roundKey;
    }
    return new TextDecoder().decode(plainBytes);
  } catch {
    return '';
  }
}

/**
 * Decodes an obfuscated Base64 string.
 */
function deobfuscateString(cipher: string): string {
  if (!cipher) return '';
  try {
    const plainChars = atob(cipher).split('').map((c, i) => 
      String.fromCharCode(c.charCodeAt(0) ^ ((LEGACY_SALT_SEED + i) & 0xff))
    );
    return plainChars.join('');
  } catch {
    try {
      return atob(cipher);
    } catch {
      return '';
    }
  }
}

/**
 * Sanitizes raw API key input:
 * - Removes leading and trailing whitespace
 * - Strips accidental wrapping single/double quotes or backticks
 */
export function sanitizeApiKey(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  const quote = trimmed[0];
  if (trimmed.length >= 2 && (quote === '"' || quote === "'" || quote === '`') && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Masks an API key for safe UI display (e.g. AIza••••••••••••••••••••••••3aB8)
 */
export function maskApiKey(key: string | undefined | null): string {
  const clean = sanitizeApiKey(key);
  if (!clean) return '';
  if (clean.length <= 8) return '••••••••';
  const prefix = clean.slice(0, 4);
  const suffix = clean.slice(-4);
  const dots = '•'.repeat(Math.max(8, clean.length - 8));
  return `${prefix}${dots}${suffix}`;
}

/**
 * Rejects empty, short, or malformed credentials without assuming a key prefix.
 */
export function isValidGeminiKeyFormat(key: string | undefined | null): boolean {
  const clean = sanitizeApiKey(key);
  return clean.length >= 16 && !/[\s\p{Cc}\p{Cf}]/u.test(clean);
}

/**
 * Returns the unlocked Gemini API key from volatile memory.
 */
export function getSecureGeminiApiKey(): string {
  if (isVaultLocked()) return '';
  return inMemoryApiKey || '';
}

export async function loadSecureGeminiApiKey(): Promise<string> {
  if (typeof window === 'undefined' || isVaultLocked()) return '';
  if (inMemoryApiKey) return inMemoryApiKey;

  const storedEncrypted = localStorage.getItem(ENCRYPTED_STORAGE_KEY)
    || localStorage.getItem(SECURE_STORAGE_KEY);
  let key = '';

  if (storedEncrypted) {
    if (storedEncrypted.startsWith('__VBE256__:')) {
      try {
        key = await decryptField(storedEncrypted);
      } catch {
        key = await decryptFieldWithKey(storedEncrypted, await getDeviceMasterKey());
      }
    } else {
      key = decryptApiKey(storedEncrypted);
    }
  }

  if (!key) {
    const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy);
      if (parsed.apiKey && (parsed.provider === 'gemini' || !parsed.provider)) {
        const candidate = sanitizeApiKey(parsed.apiKey);
        if (candidate && !candidate.includes('•')) key = candidate;
      }
    }
  }

  const clean = sanitizeApiKey(key);
  if (!clean) return '';
  await setSecureGeminiApiKey(clean);
  return clean;
}

/**
 * Saves the user's Gemini API Key in secure encrypted storage
 * and keeps vibe_engine_config synchronized with a masked key (preventing plaintext exposure).
 * Caches key in volatile memory while vault is active.
 */
let apiKeyWriteRevision = 0;

export async function setSecureGeminiApiKey(key: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const clean = sanitizeApiKey(key);
  if (!clean) {
    clearSecureGeminiApiKey();
    return;
  }

  const revision = ++apiKeyWriteRevision;
  const cipher = await encryptField(clean);
  if (revision !== apiKeyWriteRevision) return;

  localStorage.setItem(ENCRYPTED_STORAGE_KEY, cipher);
  localStorage.removeItem(SECURE_STORAGE_KEY);
  localStorage.removeItem('vibe_gemini_api_key');

  const masked = maskApiKey(clean);
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  const parsed = legacy ? JSON.parse(legacy) : {};
  parsed.engineType = 'byok';
  parsed.provider = 'gemini';
  parsed.apiKey = masked;
  parsed.maskedApiKey = masked;
  if (!parsed.modelTier) parsed.modelTier = 'gemini-3.8-flash';
  localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(parsed));
  inMemoryApiKey = clean;
}

export function clearSecureGeminiApiKey(): void {
  if (typeof window === 'undefined') return;
  apiKeyWriteRevision++;
  clearInMemoryApiKey();
  localStorage.removeItem(ENCRYPTED_STORAGE_KEY);
  localStorage.removeItem(SECURE_STORAGE_KEY);
  localStorage.removeItem('vibe_gemini_api_key');

  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (legacy) {
    const parsed = JSON.parse(legacy);
    parsed.apiKey = '';
    delete parsed.maskedApiKey;
    if (parsed.engineType === 'byok') {
      parsed.engineType = 'local';
    }
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(parsed));
  }
}

/**
 * Checks if a valid user-configured Gemini API Key exists.
 */
export function hasSecureGeminiApiKey(): boolean {
  const key = getSecureGeminiApiKey();
  return Boolean(key && key.length >= 10);
}

/**
 * Redacts any accidental API key patterns from an error string or message.
 */
export function redactSensitiveKey(message: string, currentKey?: string): string {
  if (!message) return '';
  let sanitized = message;
  if (currentKey) {
    sanitized = sanitized.split(currentKey).join('[REDACTED_API_KEY]');
  }
  return sanitized
    .replace(/AIza[0-9A-Za-z-_]{35}/g, '[REDACTED_API_KEY]')
    .replace(/key=[^&\s]+/gi, 'key=[REDACTED_API_KEY]')
    .replace(/x-goog-api-key:\s*[^\s]+/gi, 'x-goog-api-key: [REDACTED_API_KEY]');
}

export function geminiHttpError(status: number): string {
  if (status === 400) return '요청이 거부되었습니다 (HTTP 400). API 키와 모델 설정을 확인해주세요.';
  if (status === 401 || status === 403) return `API 키 인증 또는 모델 접근 권한을 확인해주세요 (HTTP ${status}).`;
  if (status === 404) return '선택한 Gemini 모델을 사용할 수 없습니다. 다른 모델을 선택해주세요 (HTTP 404).';
  if (status === 429) return 'Gemini 할당량이 초과되었습니다. 사용량과 결제 설정을 확인하거나 나중에 다시 시도해주세요 (HTTP 429).';
  return `Google API 연결 실패 (HTTP ${status})`;
}

export function geminiHttpErrorKey(status: number): TranslationKey {
  return status === 400 ? 'settings_ai_http_400'
    : status === 401 || status === 403 ? 'settings_ai_http_auth'
    : status === 404 ? 'settings_ai_http_404'
    : status === 429 ? 'settings_ai_http_429'
    : 'settings_ai_http_other';
}

/**
 * Tests a Gemini API key against Google's Generative Language endpoint
 * without leaking the key to logs.
 */
export async function testGeminiApiKeyOnline(keyToTest: string, model = 'gemini-3.8-flash'): Promise<{
  valid: boolean;
  message: string;
  messageKey: TranslationKey;
  messageParams?: Record<string, string | number>;
  statusCode?: number;
}> {
  const clean = sanitizeApiKey(keyToTest);
  if (!clean) {
    return { valid: false, message: 'API 키를 입력해주세요.', messageKey: 'settings_ai_key_required' };
  }

  // 1. First format check
  if (!isValidGeminiKeyFormat(clean)) {
    return {
      valid: false,
      message: 'API 키는 16자 이상이어야 하며 공백이나 제어 문자를 포함할 수 없습니다.',
      messageKey: 'settings_ai_key_invalid'
    };
  }

  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    return { valid: false, message: '올바른 Gemini 모델을 선택해주세요.', messageKey: 'settings_ai_model_invalid' };
  }
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': clean,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Reply with OK.' }] }],
        generationConfig: { maxOutputTokens: 128 },
      }),
    });

    if (res.ok) {
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      if (!Array.isArray(parts) || !parts.some((part: { text?: unknown }) => typeof part.text === 'string' && part.text.trim())) {
        return { valid: false, message: 'Gemini가 유효한 응답을 반환하지 않았습니다. 모델 설정을 확인해주세요.', messageKey: 'settings_ai_response_invalid' };
      }
      return { valid: true, message: 'Google Gemini 모델 응답 확인 완료', messageKey: 'settings_ai_test_success' };
    }

    const messageKey = geminiHttpErrorKey(res.status);
    return { valid: false, message: geminiHttpError(res.status), messageKey, messageParams: { status: res.status }, statusCode: res.status };
  } catch (err: unknown) {
    // Redact any possible key leakage in error
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSensitiveKey(rawMsg, clean);

    return {
      valid: false,
      message: `네트워크 연결 및 브라우저 CSP/CORS 설정을 확인해주세요: ${safeMsg}`,
      messageKey: 'settings_ai_network_error',
      messageParams: { error: safeMsg }
    };
  }
}

/**
 * Direct Client-Side Gemini Vision Call for Receipt OCR (Static SPA & Cloudflare Pages)
 * Calls `https://generativelanguage.googleapis.com` directly using the user's BYOK key.
 */
export async function directGeminiReceiptOCR(
  imageBase64: string,
  mimeType: string = 'image/webp',
  apiKey: string,
  defaultCurrency: SupportedCurrency = 'KRW'
): Promise<{ receipt: any }> {
  const cleanKey = sanitizeApiKey(apiKey);
  if (!cleanKey) {
    throw new Error('API_KEY_REQUIRED: Gemini API 키가 설정되지 않았습니다.');
  }
  if (!isValidGeminiKeyFormat(cleanKey)) {
    throw new Error('INVALID_API_KEY: API 키는 16자 이상이어야 하며 공백이나 제어 문자를 포함할 수 없습니다.');
  }

  const rawBase64 = imageBase64.replace(/^data:image\/\w+;base64,/, '');
  const today = new Date().toISOString().slice(0, 10);

  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent';

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              data: rawBase64,
              mimeType: mimeType || 'image/webp'
            }
          },
          {
            text: `You are an expert OCR receipt parsing AI. Analyze this receipt photo and extract structured transaction details.
Requirements:
1. "merchantName": Store or business name (e.g., "스타벅스 강남점", "Costco", "세븐일레븐").
2. "date": Transaction date in strict ISO-8601 format (YYYY-MM-DD). If unreadable, fallback to "${today}".
3. "totalAmount": Final total amount paid as a positive integer or float.
4. "currency": ISO currency code ("KRW", "USD", "EUR", "JPY", "GBP"). Default to "${defaultCurrency}".
5. "category": Strictly one of ["Food", "Living", "Transport", "Fixed", "Health", "Leisure", "Uncategorized"].
6. "items": Array of purchased line items with "name", "price" (positive number), and optional "quantity".
7. "confidenceScore": Float between 0.0 and 1.0.
8. NEVER extract credit card numbers, personal telephone numbers, or account numbers.`
          }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json'
    }
  };

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      const errMsg = errJson?.error?.message || `HTTP ${response.status}`;
      if (response.status === 400 && errMsg.includes('API key')) {
        throw new Error('INVALID_API_KEY: 유효하지 않은 Gemini API 키입니다. 설정에서 키를 확인해주세요.');
      }
      if (response.status === 403 || response.status === 401) {
        throw new Error('EXPIRED_API_KEY: Gemini API 키 인증에 실패했습니다 (권한 없음 또는 만료).');
      }
      throw new Error(`Gemini API 호출 실패: ${redactSensitiveKey(errMsg, cleanKey)}`);
    }

    const result = await response.json();
    const candidateText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!candidateText) {
      throw new Error('Gemini API로부터 영수증 분석 텍스트를 수신하지 못했습니다.');
    }

    const parsed = JSON.parse(candidateText);
    const validCategories = ['Food', 'Living', 'Transport', 'Fixed', 'Health', 'Leisure', 'Uncategorized'];
    const items = Array.isArray(parsed.items)
      ? parsed.items.map((it: any) => ({
          name: String(it.name || '품목').trim(),
          price: Math.abs(Number(it.price)) || 0,
          quantity: it.quantity ? Math.max(1, Number(it.quantity)) : 1,
          amount: Math.abs(Number(it.price)) || 0
        }))
      : [];

    const calculatedTotal = items.length > 0 && (!parsed.totalAmount || Number(parsed.totalAmount) === 0)
      ? items.reduce((acc: number, it: any) => acc + (it.price * (it.quantity || 1)), 0)
      : Math.abs(Number(parsed.totalAmount)) || 0;

    const receipt = {
      merchantName: String(parsed.merchantName || '영수증 결제').trim(),
      date: parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date) ? parsed.date : today,
      totalAmount: calculatedTotal,
      currency: (['KRW', 'USD', 'EUR', 'JPY', 'GBP'].includes(parsed.currency?.toUpperCase()) ? parsed.currency.toUpperCase() : defaultCurrency),
      category: validCategories.includes(parsed.category) ? parsed.category : 'Living',
      items,
      confidenceScore: typeof parsed.confidenceScore === 'number' ? Math.min(1, Math.max(0, parsed.confidenceScore)) : 0.95,
      merchant: String(parsed.merchantName || '영수증 결제').trim(),
      suggestedCategory: validCategories.includes(parsed.category) ? parsed.category : 'Living'
    };

    return { receipt };
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new Error(redactSensitiveKey(rawMsg, cleanKey));
  }
}
