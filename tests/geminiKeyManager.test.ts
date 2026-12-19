import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Lightweight localStorage in-memory mock for Node test environment
const createLocalStorageMock = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    }
  };
};

if (typeof globalThis.localStorage === 'undefined') {
  (globalThis as any).localStorage = createLocalStorageMock();
}
if (typeof (globalThis as any).window === 'undefined') {
  (globalThis as any).window = globalThis;
}

import {
  setSecureGeminiApiKey,
  getSecureGeminiApiKey,
  clearSecureGeminiApiKey,
  clearInMemoryApiKey,
  getInMemoryApiKey,
  setInMemoryApiKey,
  maskApiKey,
  decryptApiKey,
  loadSecureGeminiApiKey,
  sanitizeApiKey,
  isValidGeminiKeyFormat,
  testGeminiApiKeyOnline,
  listAvailableGeminiModels,
  ENCRYPTED_STORAGE_KEY,
  SECURE_STORAGE_KEY
} from '../src/ai/geminiKeyManager';
import { fetchAiEndpoint } from '../src/ai/aiRequest';
import { getAIEngineConfig, saveAIEngineConfig } from '../src/utils';

describe('Gemini Key Manager Security Hardening (Masking & Encrypted Storage)', () => {
  const sampleKey = 'AIzaSyA1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q';
  const newKey = 'AQ.example-test-credential-12345';

  beforeEach(() => {
    localStorage.clear();
    clearInMemoryApiKey();
  });

  it('1. Masking: maskApiKey hides sensitive key middle characters with bullet characters', () => {
    const masked = maskApiKey(sampleKey);
    expect(masked.startsWith('AIza')).toBe(true);
    expect(masked.endsWith('5P6Q')).toBe(true);
    expect(masked).toContain('••••');
    expect(masked).not.toBe(sampleKey);
  });

  it('2. Legacy obfuscation is decoded only for migration', () => {
    const iv = new Uint8Array(16);
    const plain = new TextEncoder().encode(sampleKey);
    const cipher = Array.from(plain, (byte, i) => {
      const roundKey = ((0x5a * (i + 1)) ^ iv[i % iv.length] ^ 0xa5) & 0xff;
      return (byte ^ roundKey).toString(16).padStart(2, '0');
    }).join('');
    const encoded = `enc_v2:${'00'.repeat(16)}:${cipher}`;
    expect(decryptApiKey(encoded)).toBe(sampleKey);
  });

  it('3. Plaintext Exposure Prevention: only authenticated ciphertext and a masked key are persisted', async () => {
    await setSecureGeminiApiKey(sampleKey);

    const storedEncrypted = localStorage.getItem(ENCRYPTED_STORAGE_KEY);
    expect(storedEncrypted?.startsWith('__VBE256__:')).toBe(true);
    expect(storedEncrypted).not.toContain(sampleKey);
    expect(localStorage.getItem(SECURE_STORAGE_KEY)).toBeNull();

    expect(localStorage.getItem('vibe_gemini_api_key')).toBeNull();

    const storedLegacy = localStorage.getItem('vibe_engine_config');
    expect(storedLegacy).toBeDefined();
    const parsed = JSON.parse(storedLegacy!);
    expect(parsed.apiKey).not.toBe(sampleKey);
    expect(parsed.apiKey).toContain('•');
    expect(parsed.maskedApiKey).toContain('•');

    const retrieved = getSecureGeminiApiKey();
    expect(retrieved).toBe(sampleKey);
    expect(getInMemoryApiKey()).toBe(sampleKey);
  });

  it('encrypts and restores a new opaque credential', async () => {
    await setSecureGeminiApiKey(` "${newKey}" `);
    expect(localStorage.getItem(ENCRYPTED_STORAGE_KEY)).not.toContain(newKey);
    clearInMemoryApiKey();
    await expect(loadSecureGeminiApiKey()).resolves.toBe(newKey);
  });

  it('4. Legacy stored keys migrate to AES-GCM and remove weak duplicate storage', async () => {
    const encoded = btoa(sampleKey.split('').map((char, i) =>
      String.fromCharCode(char.charCodeAt(0) ^ ((0x5a + i) & 0xff))
    ).join(''));
    localStorage.setItem(SECURE_STORAGE_KEY, encoded);

    await expect(loadSecureGeminiApiKey()).resolves.toBe(sampleKey);
    expect(localStorage.getItem(ENCRYPTED_STORAGE_KEY)?.startsWith('__VBE256__:')).toBe(true);
    expect(localStorage.getItem(SECURE_STORAGE_KEY)).toBeNull();
  });

  it('migrates an unmasked legacy engine key before exposing it to callers', async () => {
    localStorage.setItem('vibe_engine_config', JSON.stringify({
      provider: 'gemini',
      apiKey: sampleKey
    }));

    await expect(loadSecureGeminiApiKey()).resolves.toBe(sampleKey);
    expect(localStorage.getItem(ENCRYPTED_STORAGE_KEY)).toMatch(/^__VBE256__:/);
    expect(localStorage.getItem('vibe_gemini_api_key_secure_v1')).toBeNull();
    const config = JSON.parse(localStorage.getItem('vibe_engine_config') || '{}');
    expect(config.apiKey).not.toBe(sampleKey);
    expect(config.apiKey).toContain('•');
  });

  it('5. Sanitization & Validation: Handles whitespace, quotes, and format checks', () => {
    expect(sanitizeApiKey('  "AIzaSy123"  ')).toBe('AIzaSy123');
    for (const key of [sampleKey, newKey, 'another-key-1234']) {
      expect(sanitizeApiKey(`  "${key}"  `)).toBe(key);
      expect(sanitizeApiKey(` '${key}' `)).toBe(key);
      expect(isValidGeminiKeyFormat(`  "${key}"  `)).toBe(true);
      expect(isValidGeminiKeyFormat(` '${key}' `)).toBe(true);
    }
    for (const key of ['', '   ', 'x'.repeat(15), 'AQ.example key-12345', 'AQ.example\tkey-12345', 'AQ.example\u0000key-12345', 'AQ.example\u200Bkey-12345']) {
      expect(isValidGeminiKeyFormat(key)).toBe(false);
    }
  });

  it('6. Safe Clearing: clearSecureGeminiApiKey purges all stored copies cleanly', async () => {
    await setSecureGeminiApiKey(sampleKey);
    expect(getSecureGeminiApiKey()).toBe(sampleKey);

    clearSecureGeminiApiKey();
    expect(getSecureGeminiApiKey()).toBe('');
    expect(getInMemoryApiKey()).toBeNull();
    expect(localStorage.getItem('vibe_gemini_api_key_secure_v1')).toBeNull();
    expect(localStorage.getItem(ENCRYPTED_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('vibe_gemini_api_key')).toBeNull();

    const legacy = JSON.parse(localStorage.getItem('vibe_engine_config') || '{}');
    expect(legacy.apiKey).toBe('');
  });

  it('7. In-Memory Isolation: clearInMemoryApiKey purges key from memory on lock', async () => {
    await setSecureGeminiApiKey(sampleKey);
    expect(getInMemoryApiKey()).toBe(sampleKey);

    // Immediately purge memory
    clearInMemoryApiKey();
    expect(getInMemoryApiKey()).toBeNull();
  });

  it('8. Model Tier & Ollama Config: supports gemini-3.8-flash default and preserves Ollama settings', () => {
    const config = getAIEngineConfig();
    expect(config.modelTier).toBe('gemini-3.8-flash');
    expect(config.localSubMode).toBe('ollama');
    expect(config.ollamaEndpoint).toBe('http://localhost:11434');

    saveAIEngineConfig({
      engineType: 'local',
      localSubMode: 'ollama',
      ollamaEndpoint: 'http://localhost:11434',
      ollamaModel: 'llama3.2:3b',
      provider: 'gemini',
      modelTier: 'gemini-3.8-flash',
      apiKey: '',
    });

    const saved = getAIEngineConfig();
    expect(saved.engineType).toBe('local');
    expect(saved.localSubMode).toBe('ollama');
    expect(saved.ollamaModel).toBe('llama3.2:3b');
  });

  it('maps a retired local engine preference to the safe local default', () => {
    localStorage.setItem('vibe_engine_config', JSON.stringify({
      engineType: 'local',
      localSubMode: 'webllm',
      ollamaEndpoint: 'http://127.0.0.1:11434',
    }));
    const config = getAIEngineConfig();
    expect(config.engineType).toBe('local');
    expect(config.localSubMode).toBe('ollama');
    expect(config.ollamaEndpoint).toBe('http://127.0.0.1:11434');
    saveAIEngineConfig(config);
    expect(JSON.parse(localStorage.getItem('vibe_engine_config')!).localSubMode).toBe('ollama');
  });

  it.each(['legacy', 'new'])('sends the %s credential in the key header for a connection test', async (kind) => {
    const key = kind === 'new' ? newKey : sampleKey;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const res = await testGeminiApiKeyOnline(`  '${key}'  `);
    expect(res.valid).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).not.toContain('key=');
    expect(String(calledUrl)).not.toContain(key);
    expect(calledUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(calledInit?.method).toBe('POST');
    const headers = new Headers(calledInit?.headers);
    expect(headers.get('x-goog-api-key')).toBe(key);
    expect(headers.has('authorization')).toBe(false);
    fetchSpy.mockRestore();
  });

  it('rejects invalid credentials before making a connection test request', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const result = await testGeminiApiKeyOnline('AQ.invalid key-123456');
    expect(result.valid).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('uses the key header for receipt OCR via fetchAiEndpoint with failover', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(
        Response.json({ candidates: [{ content: { parts: [{ text: '{"totalAmount":12000}' }] } }] })
      );
    const res = await fetchAiEndpoint('/api/parse-receipt', {
      method: 'POST',
      body: JSON.stringify({
        image: 'data:image/webp;base64,YWJj',
        mimeType: 'image/webp',
        engineConfig: { engineType: 'byok', provider: 'gemini', apiKey: ` "${newKey}" `, modelTier: 'gemini-3.8-flash' },
      }),
    });
    expect(res.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).toContain('/gemini-3.8-flash:generateContent');
    expect(String(fetchSpy.mock.calls[1][0])).toContain('/gemini-3.1-flash-lite:generateContent');
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).not.toContain('key=');
    expect(String(url)).not.toContain(newKey);
    const headers = new Headers(init?.headers);
    expect(headers.get('x-goog-api-key')).toBe(newKey);
    expect(headers.has('authorization')).toBe(false);
    fetchSpy.mockRestore();
  });

  it('redacts new credentials from connection errors', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error(`failed ${newKey}`));
    const result = await testGeminiApiKeyOnline(newKey);
    expect(result.valid).toBe(false);
    expect(result.message).not.toContain(newKey);
    expect(result.message).toContain('[REDACTED_API_KEY]');
    fetchSpy.mockRestore();
  });

  it('lists generateContent Gemini models using the key header', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        models: [
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
        ],
      })
    );
    const models = await listAvailableGeminiModels(` "${newKey}" `);
    expect(models).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models');
    expect(new Headers(init?.headers).get('x-goog-api-key')).toBe(newKey);
    fetchSpy.mockRestore();
  });
});


