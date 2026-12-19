/**
 * Vibe Vault - Zero-Knowledge At-Rest Data Encryption & Security Architecture
 * 
 * Standards & Algorithms:
 * - Cipher: AES-GCM-256 (Authenticated Encryption with Associated Data)
 * - Key Derivation: PBKDF2 with SHA-256, 600,000 iterations (OWASP; 100,000 legacy read compatibility)
 * - Non-extractable Web Crypto Key: Device master key is generated with { extractable: false }
 *   stored in a dedicated, isolated IndexedDB keystore ('vibe-vault-keystore').
 * - Zero-Knowledge PIN Protection: User PIN is verified via encrypted token challenge.
 *   Raw PIN is never stored; keys are purged from memory on lock or inactivity.
 */

import { openDB, IDBPDatabase } from 'idb';
import { Transaction, AssetAccount, DebtItem } from '../types';
import { sanitizeCacheStorage } from '../hooks/usePWAInstall';
import {
  clearInMemoryApiKey, 
  clearSecureGeminiApiKey,
  setInMemoryApiKey, 
  getInMemoryApiKey, 
  loadSecureGeminiApiKey,
  setSecureGeminiApiKey,
} from '../ai/geminiKeyManager';

// Storage constants
const KEYSTORE_DB_NAME = 'vibe-vault-keystore';
const KEYSTORE_STORE_NAME = 'vault_keys';
const MASTER_KEY_ID = 'device_master_key_v1';
const CIPHER_PREFIX = '__VBE256__:';
const PIN_STORAGE_KEY = 'vibe_vault_pin_meta';
const LOCAL_PROFILE_STORAGE_KEY = 'vibe_vault_local_profile';
const LOCK_CONFIG_KEY = 'vibe_vault_lock_config';
const DEVICE_KEY_ID = 'device';
const BIOMETRIC_STORAGE_KEY = 'vibe_vault_biometric_meta';
const BIOMETRIC_WRAP_KEY_ID = 'biometric_wrap_key_v1';

export interface LocalVaultProfile {
  userName: string;
  pinName: string;
  createdAt: string;
}

export interface VaultLockConfig {
  enabled: boolean;
  timeoutMinutes: number; // e.g. 5, 15, 30, 0 (disabled)
  lockOnVisibilityHidden: boolean;
}

const LEGACY_PIN_PBKDF2_ITERATIONS = 100_000;
const DEFAULT_PIN_PBKDF2_ITERATIONS = 600_000;

interface PinMetadata {
  saltHex: string;
  verifyIvHex: string;
  verifyCiphertextB64: string;
  iterations?: number;
}

interface BiometricMetadata {
  credId: string;
  ivHex: string;
  wrappedPinB64: string;
  enabled: boolean;
  registeredAt: string;
}

export type VaultKeyMigrationHandler = (
  targetKey: CryptoKey,
  targetKeyId: string,
  sourceKeys: CryptoKey[]
) => Promise<void>;

let vaultKeyMigrationHandler: VaultKeyMigrationHandler | null = null;

export function registerVaultKeyMigrationHandler(handler: VaultKeyMigrationHandler): void {
  vaultKeyMigrationHandler = handler;
}

// In-Memory volatile state (cleared immediately upon lock)
let inMemoryCryptoKey: CryptoKey | null = null;
let keyMigrationInProgress = false;
let isLocked: boolean = typeof localStorage !== 'undefined' ? hasVaultPin() : false;
let keystoreDbPromise: Promise<IDBPDatabase<any>> | null = null;
let idleTimer: any = null;
let lastActiveTimestamp: number = Date.now();
let hiddenTimestamp: number | null = null;
let failedPinAttempts = 0;
let pinLockoutUntil = 0;

function resetPinFailureCounter(): void {
  failedPinAttempts = 0;
  pinLockoutUntil = 0;
}

function recordFailedPinAttempt(): number {
  failedPinAttempts += 1;
  if (failedPinAttempts >= 5) {
    const penaltySeconds = Math.min(60, 15 * Math.pow(2, failedPinAttempts - 5));
    pinLockoutUntil = Date.now() + penaltySeconds * 1000;
    return penaltySeconds;
  }
  return 0;
}

/**
 * ArrayBuffer <-> Hex / Base64 Utilities
 */
function bufferToHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBuffer(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
  }
  return bytes.buffer;
}

function bufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary);
}

function base64ToBuffer(base64: string): ArrayBuffer {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Isolated IndexedDB Keystore for storing non-extractable CryptoKeys
 */
let activeKeystoreDb: IDBPDatabase<any> | null = null;

function closeKeystoreDB(): void {
  if (activeKeystoreDb) {
    try {
      activeKeystoreDb.close();
    } catch {}
    activeKeystoreDb = null;
  }
  keystoreDbPromise = null;
}

function getKeystoreDB(): Promise<IDBPDatabase<any>> {
  if (!keystoreDbPromise) {
    keystoreDbPromise = openDB(KEYSTORE_DB_NAME, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(KEYSTORE_STORE_NAME)) {
          db.createObjectStore(KEYSTORE_STORE_NAME);
        }
      },
      blocked() {
        closeKeystoreDB();
      },
      blocking() {
        closeKeystoreDB();
      },
      terminated() {
        activeKeystoreDb = null;
        keystoreDbPromise = null;
      },
    })
      .then((db) => {
        activeKeystoreDb = db;
        return db;
      })
      .catch((err) => {
        keystoreDbPromise = null;
        throw err;
      });
  }
  return keystoreDbPromise;
}

/**
 * Derives a PBKDF2 AES-GCM-256 key from a user PIN and salt
 */
async function derivePinKey(
  pin: string,
  salt: Uint8Array,
  iterations: number = DEFAULT_PIN_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );

  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Retrieve or generate unextractable Device Master Key (AES-GCM-256)
 */
async function getOrCreateDeviceMasterKey(): Promise<CryptoKey> {
  const db = await getKeystoreDB();
  const existingKey = await db.get(KEYSTORE_STORE_NAME, MASTER_KEY_ID);
  if (existingKey instanceof CryptoKey) {
    return existingKey;
  }

  const newKey = await window.crypto.subtle.generateKey(
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );

  await db.put(KEYSTORE_STORE_NAME, newKey, MASTER_KEY_ID);
  return newKey;
}

export async function getDeviceMasterKey(): Promise<CryptoKey> {
  return getOrCreateDeviceMasterKey();
}

async function rotateVaultDataKey(targetKey: CryptoKey, targetKeyId: string, sourceKeys: CryptoKey[]): Promise<void> {
  if (!vaultKeyMigrationHandler) {
    try {
      const dbModule = await import('../storage/db');
      if (!vaultKeyMigrationHandler && typeof dbModule.migrateVaultDataKey === 'function') {
        vaultKeyMigrationHandler = dbModule.migrateVaultDataKey;
      }
    } catch {
      // Fall through to fail-closed error below
    }
  }
  if (!vaultKeyMigrationHandler) {
    throw new Error('VAULT_MIGRATION_UNAVAILABLE: 금융 데이터 키를 안전하게 변경할 수 없습니다.');
  }
  if (keyMigrationInProgress) {
    throw new Error('VAULT_MIGRATION_IN_PROGRESS: 다른 키 변경 작업이 진행 중입니다.');
  }
  keyMigrationInProgress = true;
  try {
    await vaultKeyMigrationHandler(targetKey, targetKeyId, sourceKeys);
  } finally {
    keyMigrationInProgress = false;
  }
}

/**
 * Get active encryption key from volatile memory
 */
export async function getActiveCryptoKey(): Promise<CryptoKey> {
  if (keyMigrationInProgress) {
    throw new Error('VAULT_MIGRATION_IN_PROGRESS: 금융 데이터 키 변경 중에는 저장할 수 없습니다.');
  }
  if (inMemoryCryptoKey) {
    return inMemoryCryptoKey;
  }

  // If user has set a PIN and vault is locked, require unlock first
  if (hasVaultPin() && isLocked) {
    throw new Error('VAULT_LOCKED: 금고가 잠겨 있습니다. PIN 번호를 입력해주세요.');
  }

  // Otherwise, load device master key
  const dmk = await getOrCreateDeviceMasterKey();
  inMemoryCryptoKey = dmk;
  return dmk;
}

/**
 * PIN Management (Zero-Knowledge)
 */
export function hasVaultPin(): boolean {
  return !!localStorage.getItem(PIN_STORAGE_KEY);
}

export async function setVaultPin(newPin: string): Promise<void> {
  if (!newPin || newPin.length < 4) {
    throw new Error('PIN 번호는 최소 4자리 이상이어야 합니다.');
  }
  if (hasVaultPin()) {
    throw new Error('이미 PIN이 설정되어 있습니다. PIN 보호를 해제한 뒤 다시 설정해주세요.');
  }

  const previousKey = await getActiveCryptoKey();
  const deviceKey = await getOrCreateDeviceMasterKey();
  const activeApiKey = getInMemoryApiKey() || await loadSecureGeminiApiKey();
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const pinKey = await derivePinKey(newPin, salt);

  // Encrypt a known verification token
  const enc = new TextEncoder();
  const token = enc.encode('vibe-vault-pin-verified-v1');
  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    pinKey,
    token
  );

  const meta: PinMetadata = {
    saltHex: bufferToHex(salt.buffer),
    verifyIvHex: bufferToHex(iv.buffer),
    verifyCiphertextB64: bufferToBase64(ciphertextBuffer),
    iterations: DEFAULT_PIN_PBKDF2_ITERATIONS,
  };

  const targetKeyId = `pin:${bufferToHex(salt.buffer)}`;
  localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(meta));
  let dataMigrated = false;
  try {
    await rotateVaultDataKey(pinKey, targetKeyId, [previousKey, deviceKey]);
    dataMigrated = true;
    inMemoryCryptoKey = pinKey;
    isLocked = false;
    if (activeApiKey) {
      await setSecureGeminiApiKey(activeApiKey);
    }
  } catch (err) {
    if (dataMigrated) {
      await rotateVaultDataKey(previousKey, DEVICE_KEY_ID, [pinKey]);
    }
    localStorage.removeItem(PIN_STORAGE_KEY);
    inMemoryCryptoKey = previousKey;
    throw err;
  }

  notifyLockState();
}

export async function verifyVaultPin(pin: string): Promise<boolean> {
  const metaStr = localStorage.getItem(PIN_STORAGE_KEY);
  if (!metaStr) return true;

  try {
    const meta: PinMetadata = JSON.parse(metaStr);
    const salt = new Uint8Array(hexToBuffer(meta.saltHex));
    const iv = new Uint8Array(hexToBuffer(meta.verifyIvHex));
    const ciphertext = base64ToBuffer(meta.verifyCiphertextB64);

    const iterations = typeof meta.iterations === 'number' && meta.iterations >= LEGACY_PIN_PBKDF2_ITERATIONS
      ? meta.iterations
      : LEGACY_PIN_PBKDF2_ITERATIONS;
    const pinKey = await derivePinKey(pin, salt, iterations);
    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      pinKey,
      ciphertext
    );

    const dec = new TextDecoder();
    const token = dec.decode(decryptedBuffer);
    if (token === 'vibe-vault-pin-verified-v1') {
      inMemoryCryptoKey = pinKey;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function removeVaultPin(currentPin: string): Promise<boolean> {
  const isValid = await verifyVaultPin(currentPin);
  if (!isValid) return false;

  const pinKey = inMemoryCryptoKey;
  if (!pinKey) {
    throw new Error('VAULT_KEY_UNAVAILABLE: PIN 인증 키를 불러오지 못했습니다.');
  }
  const deviceKey = await getOrCreateDeviceMasterKey();
  const activeApiKey = getInMemoryApiKey() || await loadSecureGeminiApiKey();

  await rotateVaultDataKey(deviceKey, DEVICE_KEY_ID, [pinKey, deviceKey]);
  inMemoryCryptoKey = deviceKey;
  try {
    if (activeApiKey) {
      await setSecureGeminiApiKey(activeApiKey);
    }
  } catch (err) {
    await rotateVaultDataKey(pinKey, `pin:${(JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) as string) as PinMetadata).saltHex}`, [deviceKey]);
    inMemoryCryptoKey = pinKey;
    throw err;
  }

  localStorage.removeItem(PIN_STORAGE_KEY);
  localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
  isLocked = false;
  notifyLockState();
  return true;
}

/**
 * Local Account Profile (Stored strictly on-device in localStorage)
 */
export function getLocalVaultProfile(): LocalVaultProfile | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LOCAL_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalVaultProfile>;
    if (!parsed || typeof parsed.userName !== 'string' || !parsed.userName.trim()) {
      return null;
    }
    return {
      userName: parsed.userName.trim(),
      pinName: typeof parsed.pinName === 'string' && parsed.pinName.trim()
        ? parsed.pinName.trim()
        : '마스터 PIN',
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveLocalVaultProfile(profile: { userName: string; pinName: string }): LocalVaultProfile {
  const sanitized: LocalVaultProfile = {
    userName: profile.userName.trim().slice(0, 40),
    pinName: (profile.pinName.trim() || '마스터 PIN').slice(0, 40),
    createdAt: new Date().toISOString(),
  };
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(LOCAL_PROFILE_STORAGE_KEY, JSON.stringify(sanitized));
  }
  return sanitized;
}

export function clearLocalVaultProfile(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(LOCAL_PROFILE_STORAGE_KEY);
  }
}

/**
 * Resets all vault security parameters, PIN credentials, and in-memory keys
 */
export function resetVaultSecurity(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
  localStorage.removeItem(LOCAL_PROFILE_STORAGE_KEY);
  localStorage.removeItem(LOCK_CONFIG_KEY);
  localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
  sessionStorage.removeItem('vibe_vault_setup_skipped');
  inMemoryCryptoKey = null;
  resetPinFailureCounter();
  clearSecureGeminiApiKey();
  isLocked = false;
  notifyLockState();
}

/**
 * Vault Lock & Memory Sanitization
 */
export function isVaultLocked(): boolean {
  return isLocked;
}

export type GuestWipeCallback = () => Promise<void>;
let guestWipeCallback: GuestWipeCallback | null = null;

export function registerGuestWipeHandler(cb: GuestWipeCallback): void {
  guestWipeCallback = cb;
}

/**
 * Ephemeral Guest Mode Wipe:
 * If the user has NOT set a Master Vault PIN, session data is strictly volatile.
 * Clears all stores in IndexedDB, removes session markers, and resets UI state.
 */
export async function wipeGuestSessionData(): Promise<void> {
  clearSecureGeminiApiKey();
  if (guestWipeCallback) {
    try {
      await guestWipeCallback();
    } catch (err) {
      console.warn('[Ephemeral Guest Mode] Callback wipe error:', err);
    }
  } else if (typeof indexedDB !== 'undefined') {
    let db: IDBPDatabase<any> | null = null;
    try {
      db = await openDB('vibe-vault-db', 7, {
        upgrade(database, _oldVersion, _newVersion, transaction) {
          let txStore;
          if (!database.objectStoreNames.contains('transactions')) {
            txStore = database.createObjectStore('transactions', { keyPath: 'id' });
          } else {
            txStore = transaction.objectStore('transactions');
          }
          if (!txStore.indexNames.contains('by-date')) txStore.createIndex('by-date', 'date');
          if (!txStore.indexNames.contains('by-category')) txStore.createIndex('by-category', 'category');
          if (!txStore.indexNames.contains('by-type')) txStore.createIndex('by-type', 'type');

          let assetStore;
          if (!database.objectStoreNames.contains('assetAccounts')) {
            assetStore = database.createObjectStore('assetAccounts', { keyPath: 'id' });
          } else {
            assetStore = transaction.objectStore('assetAccounts');
          }
          if (!assetStore.indexNames.contains('by-type')) assetStore.createIndex('by-type', 'assetType');
          if (!assetStore.indexNames.contains('by-institution')) assetStore.createIndex('by-institution', 'institution');

          let debtStore;
          if (!database.objectStoreNames.contains('debts')) {
            debtStore = database.createObjectStore('debts', { keyPath: 'id' });
          } else {
            debtStore = transaction.objectStore('debts');
          }
          if (!debtStore.indexNames.contains('by-type')) debtStore.createIndex('by-type', 'type');
          if (!debtStore.indexNames.contains('by-counterparty')) debtStore.createIndex('by-counterparty', 'counterpartyOrBank');

          let spaceStore;
          if (!database.objectStoreNames.contains('spaces')) {
            spaceStore = database.createObjectStore('spaces', { keyPath: 'id' });
          } else {
            spaceStore = transaction.objectStore('spaces');
          }
          if (!spaceStore.indexNames.contains('by-created')) spaceStore.createIndex('by-created', 'createdAt');

          if (!database.objectStoreNames.contains('vaultMetadata')) {
            database.createObjectStore('vaultMetadata');
          }

          let scanStore;
          if (!database.objectStoreNames.contains('pending_scans')) {
            scanStore = database.createObjectStore('pending_scans', { keyPath: 'id' });
          } else {
            scanStore = transaction.objectStore('pending_scans');
          }
          if (!scanStore.indexNames.contains('by-created')) scanStore.createIndex('by-created', 'createdAt');
        },
        blocked() {
          try { db?.close(); } catch {}
        },
        blocking() {
          try { db?.close(); } catch {}
        }
      });
      const storeNames = ['transactions', 'assetAccounts', 'debts', 'pending_scans'].filter(name => db!.objectStoreNames.contains(name));
      if (storeNames.length > 0) {
        const tx = db.transaction(storeNames as any, 'readwrite');
        for (const store of storeNames) {
          await tx.objectStore(store as any).clear();
        }
        await tx.done;
      }
    } catch (err) {
      console.warn('[Ephemeral Guest Mode] Direct IDB wipe error:', err);
    } finally {
      try {
        db?.close();
      } catch {}
    }
  }

  // Clear sensitive keys & session markers
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem('vibe_vault_setup_skipped');
    sessionStorage.removeItem('vibe_active_guest_session');
  }

  // Dispatch custom events to inform all components of zero clean slate
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vibe-vault-data-reset', {
      detail: { reason: 'ephemeral_guest_lock' }
    }));
    window.dispatchEvent(new CustomEvent('vibe-vault-data-changed', {
      detail: { reason: 'ephemeral_guest_lock' }
    }));
  }
}

export function lockVault(): void {
  // Purge crypto key from memory
  inMemoryCryptoKey = null;
  isLocked = true;

  // Session Purge on Lock: immediately purge sensitive key from volatile memory
  clearInMemoryApiKey();

  // Ephemeral Guest Mode: If the user has NOT set a vault PIN, wipe volatile data back to zero
  if (!hasVaultPin()) {
    wipeGuestSessionData().catch((err) => {
      console.error('[Ephemeral Guest Mode] Failed to wipe guest data on lock:', err);
    });
  }

  notifyLockState();

  // Security Hardening Item #5: Evict any non-static / accidental cache entries upon lock
  sanitizeCacheStorage().catch(() => {});
}

export async function unlockVault(pin?: string): Promise<{ success: boolean; error?: string }> {
  if (hasVaultPin()) {
    const now = Date.now();
    if (pinLockoutUntil > now) {
      const remainingSeconds = Math.ceil((pinLockoutUntil - now) / 1000);
      return {
        success: false,
        error: `PIN 입력 오류가 누적되었습니다. ${remainingSeconds}초 후 다시 시도해주세요.`,
      };
    }
    if (!pin) {
      return { success: false, error: 'PIN 번호를 입력해주세요.' };
    }
    const valid = await verifyVaultPin(pin);
    if (!valid) {
      const penaltySeconds = recordFailedPinAttempt();
      if (penaltySeconds > 0) {
        return {
          success: false,
          error: `PIN 번호가 반복 일치하지 않아 ${penaltySeconds}초간 입력이 제한됩니다.`,
        };
      }
      return { success: false, error: '올바르지 않은 PIN 번호입니다.' };
    }
    resetPinFailureCounter();
  } else {
    // No PIN configured: unlock directly using Device Master Key
    inMemoryCryptoKey = await getOrCreateDeviceMasterKey();
  }

  const targetKey = inMemoryCryptoKey;
  if (!targetKey) {
    throw new Error('VAULT_KEY_UNAVAILABLE: 금고 암호화 키를 불러오지 못했습니다.');
  }
  const pinMetadata = hasVaultPin()
    ? JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) as string) as PinMetadata
    : null;
  const targetKeyId = pinMetadata ? `pin:${pinMetadata.saltHex}` : DEVICE_KEY_ID;
  const deviceKey = await getOrCreateDeviceMasterKey();
  await rotateVaultDataKey(
    targetKey,
    targetKeyId,
    [deviceKey]
  );

  isLocked = false;
  lastActiveTimestamp = Date.now();

  try {
    const apiKey = await loadSecureGeminiApiKey();
    if (apiKey) {
      setInMemoryApiKey(apiKey);
    }
  } catch (err) {
    inMemoryCryptoKey = null;
    clearInMemoryApiKey();
    isLocked = hasVaultPin();
    const message = err instanceof Error ? err.message : '저장된 API 키를 복구할 수 없습니다.';
    return { success: false, error: message };
  }

  notifyLockState();
  return { success: true };
}

/**
 * WebAuthn Biometric & Passkey Quick Unlock Helpers
 */
async function getOrCreateBiometricWrapKey(): Promise<CryptoKey> {
  const db = await getKeystoreDB();
  const existingKey = await db.get(KEYSTORE_STORE_NAME, BIOMETRIC_WRAP_KEY_ID);
  if (existingKey instanceof CryptoKey) {
    return existingKey;
  }
  const newKey = await window.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  await db.put(KEYSTORE_STORE_NAME, newKey, BIOMETRIC_WRAP_KEY_ID);
  return newKey;
}

export async function isBiometricAvailable(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !window.PublicKeyCredential ||
    typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export function isBiometricUnlockEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const metaStr = localStorage.getItem(BIOMETRIC_STORAGE_KEY);
    if (!metaStr) return false;
    const meta: BiometricMetadata = JSON.parse(metaStr);
    return Boolean(meta.enabled && meta.credId && hasVaultPin());
  } catch {
    return false;
  }
}

export function getVaultSecurityErrorKey(error: unknown): import('../locales').TranslationKey | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.message.startsWith('VAULT_MIGRATION_UNAVAILABLE:')) return 'settings_vault_migration_unavailable';
  if (error.message.startsWith('VAULT_MIGRATION_IN_PROGRESS:')) return 'settings_vault_migration_in_progress';
  if (error.message.startsWith('VAULT_LOCKED:')) return 'settings_vault_locked';
  if (error.message.startsWith('VAULT_KEY_UNAVAILABLE:')) return 'settings_vault_key_unavailable';
  if (error.message.startsWith('VAULT_KEY_MISMATCH:')) return 'settings_vault_key_mismatch';
  if (error.message === '이미 PIN이 설정되어 있습니다. PIN 보호를 해제한 뒤 다시 설정해주세요.') return 'settings_pin_already_set';
  if (error.message === 'PIN 번호는 최소 4자리 이상이어야 합니다.') return 'settings_pin_minimum';
  return undefined;
}

export async function registerBiometricUnlock(pin: string): Promise<{ success: boolean; error?: string; errorKey?: import('../locales').TranslationKey }> {
  if (!pin || pin.length < 4) {
    return { success: false, error: 'PIN 번호는 최소 4자리 이상이어야 합니다.', errorKey: 'settings_pin_minimum' };
  }
  if (!hasVaultPin()) {
    return { success: false, error: '생체 인증을 활성화하려면 먼저 마스터 PIN을 설정해야 합니다.', errorKey: 'settings_biometric_pin_required' };
  }

  const valid = await verifyVaultPin(pin);
  if (!valid) {
    return { success: false, error: '입력하신 PIN 번호가 올바르지 않습니다.', errorKey: 'settings_pin_wrong' };
  }

  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return { success: false, error: '현재 환경에서 WebAuthn 생체 인증을 지원하지 않습니다.', errorKey: 'settings_biometric_unsupported' };
  }

  const supported = await isBiometricAvailable();
  if (!supported) {
    return { success: false, error: '기기 생체 인증 장치(지문/Face ID/Windows Hello)를 사용할 수 없습니다.', errorKey: 'settings_biometric_unavailable' };
  }

  try {
    const challenge = window.crypto.getRandomValues(new Uint8Array(32));
    const userId = window.crypto.getRandomValues(new Uint8Array(16));

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'Vibe Vault Pro'
        },
        user: {
          id: userId,
          name: 'vault-master-user',
          displayName: 'Vault Master User'
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' },  // ES256
          { alg: -257, type: 'public-key' } // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred'
        },
        timeout: 60000,
        attestation: 'none'
      }
    })) as PublicKeyCredential | null;

    if (!credential) {
      return { success: false, error: '생체 인증 등록이 취소되었습니다.', errorKey: 'settings_biometric_cancelled' };
    }

    const wrapKey = await getOrCreateBiometricWrapKey();
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const enc = new TextEncoder();
    const encryptedPinBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      wrapKey,
      enc.encode(pin)
    );

    const meta: BiometricMetadata = {
      credId: bufferToBase64(credential.rawId),
      ivHex: bufferToHex(iv.buffer),
      wrappedPinB64: bufferToBase64(encryptedPinBuf),
      enabled: true,
      registeredAt: new Date().toISOString()
    };

    localStorage.setItem(BIOMETRIC_STORAGE_KEY, JSON.stringify(meta));
    return { success: true };
  } catch (err: any) {
    console.warn('[WebAuthn] Enrollment failed:', err);
    return err.message
      ? { success: false, error: err.message }
      : { success: false, error: '생체 인증 등록 중 오류가 발생했습니다.', errorKey: 'settings_biometric_failed' };
  }
}

export async function authenticateBiometricUnlock(): Promise<{ success: boolean; error?: string }> {
  if (typeof window === 'undefined' || !navigator.credentials) {
    return { success: false, error: '생체 인증을 지원하지 않는 환경입니다.' };
  }

  const metaStr = localStorage.getItem(BIOMETRIC_STORAGE_KEY);
  if (!metaStr) {
    return { success: false, error: '등록된 생체 인증 정보가 없습니다.' };
  }

  try {
    const meta: BiometricMetadata = JSON.parse(metaStr);
    if (!meta.enabled || !meta.credId || !meta.wrappedPinB64) {
      return { success: false, error: '생체 인증이 비활성화되어 있습니다.' };
    }

    const challenge = window.crypto.getRandomValues(new Uint8Array(32));
    const credIdBuffer = base64ToBuffer(meta.credId);

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        timeout: 60000,
        userVerification: 'required',
        allowCredentials: [
          {
            id: credIdBuffer,
            type: 'public-key'
          }
        ]
      }
    });

    if (!assertion) {
      return { success: false, error: '생체 인증이 완료되지 않았습니다.' };
    }

    const wrapKey = await getOrCreateBiometricWrapKey();
    const iv = new Uint8Array(hexToBuffer(meta.ivHex));
    const ciphertext = base64ToBuffer(meta.wrappedPinB64);

    const decryptedBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      wrapKey,
      ciphertext
    );

    const pin = new TextDecoder().decode(decryptedBuffer);
    return await unlockVault(pin);
  } catch (err: any) {
    console.warn('[WebAuthn] Authentication failed:', err);
    return { success: false, error: err.message || '생체 인증에 실패했습니다.' };
  }
}

export async function disableBiometricUnlock(): Promise<void> {
  localStorage.removeItem(BIOMETRIC_STORAGE_KEY);
  try {
    const db = await getKeystoreDB();
    await db.delete(KEYSTORE_STORE_NAME, BIOMETRIC_WRAP_KEY_ID);
  } catch {
    // Ignore keystore cleanup error
  }
}


/**
 * Auto-Lock Configuration & Inactivity Watcher
 */
export function getAutoLockConfig(): VaultLockConfig {
  try {
    const stored = localStorage.getItem(LOCK_CONFIG_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      return {
        enabled: parsed.enabled ?? true,
        timeoutMinutes: typeof parsed.timeoutMinutes === 'number' ? parsed.timeoutMinutes : 15,
        lockOnVisibilityHidden: parsed.lockOnVisibilityHidden ?? true
      };
    }
  } catch {}

  return {
    enabled: true,
    timeoutMinutes: 15,
    lockOnVisibilityHidden: true
  };
}

export function saveAutoLockConfig(config: Partial<VaultLockConfig>): void {
  const current = getAutoLockConfig();
  const updated = { ...current, ...config };
  localStorage.setItem(LOCK_CONFIG_KEY, JSON.stringify(updated));
}

function notifyLockState(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('vault-lock-state-changed', {
      detail: { isLocked }
    }));
  }
}

export function subscribeVaultLock(callback: (locked: boolean) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<{ isLocked: boolean }>;
    callback(custom.detail?.isLocked ?? isLocked);
  };
  window.addEventListener('vault-lock-state-changed', handler);
  return () => window.removeEventListener('vault-lock-state-changed', handler);
}

/**
 * Inactivity & Tab Visibility Auto-Lock Watcher
 */
export function initAutoLockWatcher(): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleActivity = () => {
    lastActiveTimestamp = Date.now();
  };

  const handleVisibilityChange = () => {
    const config = getAutoLockConfig();
    if (!config.enabled) return;

    if (document.visibilityState === 'hidden') {
      hiddenTimestamp = Date.now();
    } else if (document.visibilityState === 'visible' && hiddenTimestamp) {
      const elapsed = Date.now() - hiddenTimestamp;
      const timeoutMs = config.timeoutMinutes * 60 * 1000;
      if (timeoutMs === 0 || (timeoutMs > 0 && elapsed >= timeoutMs)) {
        lockVault();
      }
      hiddenTimestamp = null;
    }
  };

  const activityEvents = ['mousemove', 'keydown', 'touchstart', 'scroll'];
  activityEvents.forEach(evt => window.addEventListener(evt, handleActivity, { passive: true }));
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // Periodic interval check every 15 seconds
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = setInterval(() => {
    const config = getAutoLockConfig();
    if (!config.enabled || isLocked || config.timeoutMinutes <= 0) return;

    const idleElapsed = Date.now() - lastActiveTimestamp;
    if (idleElapsed >= config.timeoutMinutes * 60 * 1000) {
      lockVault();
    }
  }, 15000);

  return () => {
    activityEvents.forEach(evt => window.removeEventListener(evt, handleActivity));
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (idleTimer) clearInterval(idleTimer);
  };
}

/**
 * Field-Level Encryption Primitive: AES-GCM-256
 */
export async function encryptField(plaintext: string | null | undefined): Promise<string> {
  if (!plaintext || typeof plaintext !== 'string') {
    return plaintext ?? '';
  }

  // Already encrypted check
  if (plaintext.startsWith(CIPHER_PREFIX)) {
    return plaintext;
  }

  return encryptFieldWithKey(plaintext, await getActiveCryptoKey());
}

export async function encryptFieldWithKey(plaintext: string, key: CryptoKey): Promise<string> {
  if (plaintext.startsWith(CIPHER_PREFIX)) {
    throw new Error('FIELD_ALREADY_ENCRYPTED: Decrypt the field before encrypting it with an explicit key.');
  }

  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded
  );
  return `${CIPHER_PREFIX}${bufferToHex(iv.buffer)}:${bufferToBase64(ciphertextBuffer)}`;
}

export async function decryptFieldWithKey(ciphertextOrPlain: string, key: CryptoKey): Promise<string> {
  if (!ciphertextOrPlain.startsWith(CIPHER_PREFIX)) {
    return ciphertextOrPlain;
  }

  const payload = ciphertextOrPlain.slice(CIPHER_PREFIX.length);
  const colonIndex = payload.indexOf(':');
  if (colonIndex === -1) {
    throw new Error('CORRUPTED_VAULT_FIELD: Encrypted field is malformed.');
  }

  const iv = new Uint8Array(hexToBuffer(payload.slice(0, colonIndex)));
  if (iv.length !== 12) {
    throw new Error('CORRUPTED_VAULT_FIELD: Encrypted field has an invalid IV.');
  }
  const ciphertext = base64ToBuffer(payload.slice(colonIndex + 1));
  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  );
  return new TextDecoder().decode(decryptedBuffer);
}

/**
 * Field-Level Decryption Primitive: AES-GCM-256
 */
export async function decryptField(ciphertextOrPlain: string | null | undefined): Promise<string> {
  if (!ciphertextOrPlain || typeof ciphertextOrPlain !== 'string') {
    return ciphertextOrPlain ?? '';
  }

  // If not encrypted, return as is (Legacy plain text backward compatibility)
  if (!ciphertextOrPlain.startsWith(CIPHER_PREFIX)) {
    return ciphertextOrPlain;
  }

  if (isLocked) {
    return '••••••••';
  }

  return decryptFieldWithKey(ciphertextOrPlain, await getActiveCryptoKey());
}

/**
 * Transparent Entity-Level Transformers
 */

export async function encryptTransaction(tx: Transaction): Promise<Transaction> {
  return {
    ...tx,
    description: await encryptField(tx.description),
    paymentMethod: tx.paymentMethod ? await encryptField(tx.paymentMethod) : tx.paymentMethod
  };
}

export async function decryptTransaction(tx: Transaction): Promise<Transaction> {
  return {
    ...tx,
    description: await decryptField(tx.description),
    paymentMethod: tx.paymentMethod ? await decryptField(tx.paymentMethod) : tx.paymentMethod
  };
}

export async function encryptAssetAccount(account: AssetAccount): Promise<AssetAccount> {
  return {
    ...account,
    accountNumberMasked: account.accountNumberMasked ? await encryptField(account.accountNumberMasked) : account.accountNumberMasked,
    note: account.note ? await encryptField(account.note) : account.note
  };
}

export async function decryptAssetAccount(account: AssetAccount): Promise<AssetAccount> {
  return {
    ...account,
    accountNumberMasked: account.accountNumberMasked ? await decryptField(account.accountNumberMasked) : account.accountNumberMasked,
    note: account.note ? await decryptField(account.note) : account.note
  };
}

export async function encryptDebtItem(debt: DebtItem): Promise<DebtItem> {
  return {
    ...debt,
    notes: debt.notes ? await encryptField(debt.notes) : debt.notes,
    counterpartyOrBank: await encryptField(debt.counterpartyOrBank),
    name: await encryptField(debt.name)
  };
}

export async function decryptDebtItem(debt: DebtItem): Promise<DebtItem> {
  return {
    ...debt,
    notes: debt.notes ? await decryptField(debt.notes) : debt.notes,
    counterpartyOrBank: await decryptField(debt.counterpartyOrBank),
    name: await decryptField(debt.name)
  };
}
