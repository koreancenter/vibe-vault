import { afterEach, describe, expect, it, vi } from 'vitest';
import { onRequest } from '../functions/assets/[[path]]';
import { fetchAiEndpoint } from '../src/ai/aiRequest';
import { testGeminiApiKeyOnline } from '../src/ai/geminiKeyManager';
import { parseReceiptWithResilience } from '../src/autonomousFinance';
import { extractFinancialQueryIntent } from '../src/finance/queryEngine';
import { readFileSync } from 'node:fs';
import type { AIEngineConfig } from '../src/utils';

const key = `AIza${'x'.repeat(35)}`;
const engineConfig: AIEngineConfig = { engineType: 'byok', provider: 'gemini', apiKey: key, modelTier: 'gemini-3.8-flash' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Cloudflare Pages asset routing', () => {
  it('revalidates HTML while keeping hashed assets immutable', () => {
    const headers = readFileSync('public/_headers', 'utf8');
    const cacheControl = (path: string) => {
      const section = headers.split(/\n\n+/).find((block) => block.split('\n')[0] === path);
      return section?.match(/^\s+Cache-Control:\s*(.+)$/m)?.[1];
    };
    expect(cacheControl('/')).toBe('no-cache, must-revalidate');
    expect(cacheControl('/index.html')).toBe('no-cache, must-revalidate');
    expect(cacheControl('/assets/*')).toBe('public, max-age=31536000, immutable');
  });

  it('routes asset requests through the function and retains a directory-level 404', () => {
    const routes = JSON.parse(readFileSync('public/_routes.json', 'utf8'));
    expect(routes.include).toContain('/assets/*');
    expect(routes.exclude).toEqual([]);
    expect(readFileSync('public/assets/404.html', 'utf8')).toContain('Asset Not Found');
  });

  it('passes existing assets and conditional responses through unchanged', async () => {
    for (const status of [200, 304]) {
      const asset = new Response(status === 200 ? 'css' : null, { status });
      expect(await onRequest({ next: async () => asset })).toBe(asset);
    }
  });

  it('returns an uncached plain-text 404 for a missing asset', async () => {
    const response = await onRequest({ next: async () => new Response('404', { status: 404 }) });
    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.text()).toBe('Asset Not Found');
  });
});

describe('static production Gemini BYOK', () => {
  it.each([
    ['/api/parse', { text: 'coffee 5000' }, [{ amount: 5000 }], 'items'],
    ['/api/parse-assets', { text: 'bank account' }, [{ name: 'Bank', type: 'BANK' }], 'assets'],
    ['/api/query-intent', { query: 'food spending' }, { metric: 'category_sum' }, 'parameters'],
    ['/api/parse-receipt', { image: 'data:image/webp;base64,YWJj', mimeType: 'image/webp' }, { totalAmount: 5000 }, 'receipt'],
    ['/api/parse-asset-screenshot', { image: 'YWJj', mimeType: 'image/webp' }, { institution: 'Bank', currentBalance: 5000 }, 'asset'],
  ] as const)('calls Gemini directly for %s', async (path, input, result, property) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }],
    }), { status: 200 }));
    const response = await fetchAiEndpoint(path, {
      method: 'POST',
      body: JSON.stringify({ ...input, engineConfig }),
    });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe(key);
    expect(String(url)).not.toContain(key);
    expect(await response.json()).toMatchObject({ [property]: result, source: 'gemini' });
  });

  it('anonymizes text before sending it to Gemini', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '[]' }] } }],
    })));
    await fetchAiEndpoint('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'card 1234-5678-9012-3456', engineConfig }),
    });
    expect(String(fetchSpy.mock.calls[0][1]?.body)).not.toContain('1234-5678-9012-3456');
    expect(String(fetchSpy.mock.calls[0][1]?.body)).toContain('[CARD]');
  });

  it('uses the key header for inference with a new credential', async () => {
    const newKey = 'AQ.example-test-credential-12345';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ text: '[]' }] } }],
    }));
    await fetchAiEndpoint('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'test', engineConfig: { ...engineConfig, apiKey: ` '${newKey}' ` } }),
    });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(String(url)).not.toContain('key=');
    expect(String(url)).not.toContain(newKey);
    const headers = new Headers(init?.headers);
    expect(headers.get('x-goog-api-key')).toBe(newKey);
    expect(headers.has('authorization')).toBe(false);
  });

  it('rejects credentials with internal whitespace before inference', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(fetchAiEndpoint('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'test', engineConfig: { ...engineConfig, apiKey: 'AQ.bad credential-12345' } }),
    })).rejects.toThrow('INVALID_API_KEY');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('never retries Gemini key validation through a nonexistent local API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(`network ${key}`));
    const result = await testGeminiApiKeyOnline(key);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.valid).toBe(false);
    expect(result.message).not.toContain(key);
  });

  it.each([400, 401, 403, 404, 429, 500])('reports HTTP %s as a failed model test', async (status) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));
    const result = await testGeminiApiKeyOnline(key, 'gemini-3.5-flash-lite');
    expect(result.valid).toBe(false);
    expect(result.statusCode).toBe(status);
    expect(result.message).toContain(`HTTP ${status}`);
    expect(fetchSpy.mock.calls[0][0]).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('does not mark an empty successful response as verified', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ candidates: [] }));
    const result = await testGeminiApiKeyOnline(key);
    expect(result.valid).toBe(false);
  });

  it('surfaces Gemini quota errors instead of silently using local query parsing', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 429 }));
    await expect(extractFinancialQueryIntent('food spending', engineConfig))
      .rejects.toThrow('HTTP 429');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('accepts a direct Gemini receipt as a cloud scan', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        merchantName: 'Cafe', date: '2026-12-12', totalAmount: 5000,
        currency: 'KRW', category: 'Food', items: [], confidenceScore: 0.9,
      }) }] } }],
    })));
    const result = await parseReceiptWithResilience({
      imageBase64: 'YWJj',
      engineConfig,
      maxRetries: 1,
    });
    expect(result.source).toBe('gemini');
    expect(result.receipt.totalAmount).toBe(5000);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\//);
  });

  it('rejects a screenshot response without an extracted balance', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"institution":"Bank"}' }] } }],
    })));
    await expect(fetchAiEndpoint('/api/parse-asset-screenshot', {
      method: 'POST',
      body: JSON.stringify({ image: 'YWJj', engineConfig }),
    })).rejects.toThrow('금액');
  });

  it('preserves local-server routing for local mode', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    await fetchAiEndpoint('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'test', engineConfig: { ...engineConfig, engineType: 'local' } }),
    });
    expect(fetchSpy.mock.calls[0][0]).toBe('/api/parse');
  });

  it('rejects unsupported cloud providers without sending keys to a local API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await expect(fetchAiEndpoint('/api/parse', {
      method: 'POST',
      body: JSON.stringify({ text: 'test', engineConfig: { ...engineConfig, provider: 'openai' } }),
    })).rejects.toThrow('Gemini');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
