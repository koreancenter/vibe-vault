import { anonymizeFinancialInput } from '../security/piiSanitizer';
import { generateSecureId } from '../identifiers';
import { geminiHttpError, isValidGeminiKeyFormat, redactSensitiveKey, sanitizeApiKey } from './geminiKeyManager';
export { geminiHttpErrorKey } from './geminiKeyManager';
import {
  DEFAULT_GEMINI_MODEL,
  getGeminiCandidateModels,
  isRetryableGeminiStatus,
  stripImageDataUrlPrefix,
} from './models';
import type { AIEngineConfig } from '../utils';
import type { TranslationKey } from '../locales';

export class LocalizedAiRequestError extends Error {
  constructor(
    message: string,
    readonly translationKey: TranslationKey,
    readonly translationParams?: Record<string, string | number>,
  ) {
    super(message);
    this.name = 'LocalizedAiRequestError';
  }
}

type AiEndpoint = '/api/parse' | '/api/parse-assets' | '/api/query-intent'
  | '/api/parse-receipt' | '/api/parse-asset-screenshot';

interface AiRequestBody {
  engineConfig?: Partial<AIEngineConfig>;
  text?: string;
  prompt?: string;
  query?: string;
  image?: string;
  mimeType?: string;
  defaultCurrency?: string;
}

export async function fetchAiEndpoint(path: AiEndpoint, init: RequestInit): Promise<Response> {
  const body: AiRequestBody = JSON.parse(String(init.body));
  const config = body.engineConfig;
  if (config?.engineType !== 'byok') {
    return fetch(path, init);
  }
  if (config.provider !== 'gemini') {
    throw new LocalizedAiRequestError('Gemini 클라우드 AI만 지원합니다. 설정에서 Gemini를 선택해주세요.', 'settings_ai_gemini_only');
  }

  const key = sanitizeApiKey(config.apiKey);
  if (!key) throw new LocalizedAiRequestError('API_KEY_REQUIRED: Gemini API 키가 필요합니다.', 'settings_ai_key_required');
  if (!isValidGeminiKeyFormat(key)) {
    throw new LocalizedAiRequestError('INVALID_API_KEY: API 키는 16자 이상이어야 하며 공백이나 제어 문자를 포함할 수 없습니다.', 'settings_ai_key_invalid');
  }

  const prompts = await import('./prompts');
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const text = anonymizeFinancialInput((body.text || body.prompt || body.query || '').trim());
  const isImage = path === '/api/parse-receipt' || path === '/api/parse-asset-screenshot';
  const instruction = path === '/api/parse'
    ? prompts.getTransactionParseInstruction(today)
    : path === '/api/parse-assets'
      ? prompts.SMART_ASSET_INSTRUCTION
      : path === '/api/query-intent'
        ? prompts.getQueryIntentInstruction(today, now.getFullYear(), now.getMonth() + 1)
        : path === '/api/parse-receipt'
          ? prompts.getReceiptPrompt(today, body.defaultCurrency)
          : prompts.ASSET_SCREENSHOT_PROMPT;
  const schema = path === '/api/parse'
    ? prompts.TRANSACTION_PARSE_SCHEMA
    : path === '/api/parse-assets'
      ? prompts.SMART_ASSET_SCHEMA
      : path === '/api/query-intent'
        ? prompts.QUERY_INTENT_SCHEMA
        : path === '/api/parse-receipt'
          ? prompts.RECEIPT_SCHEMA
          : prompts.ASSET_SCREENSHOT_SCHEMA;
  if (isImage && !body.image) throw new Error('이미지 데이터가 필요합니다.');

  const parts = isImage
    ? [{ inlineData: { data: stripImageDataUrlPrefix(body.image!), mimeType: body.mimeType || 'image/webp' } }, { text: instruction }]
    : [{ text }];
  const preferredModel = config.modelTier || DEFAULT_GEMINI_MODEL;
  if (!/^[a-zA-Z0-9._-]+$/.test(preferredModel)) throw new LocalizedAiRequestError('유효하지 않은 Gemini 모델입니다.', 'settings_ai_model_invalid');
  const candidateModels = getGeminiCandidateModels(preferredModel);
  let response: Response | undefined;
  let usedModel = preferredModel;
  let lastNetworkError: unknown;
  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    try {
      const attempt = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          ...(isImage ? {} : { systemInstruction: { parts: [{ text: instruction }] } }),
          generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
        }),
      });
      response = attempt;
      usedModel = model;
      if (attempt.ok || !isRetryableGeminiStatus(attempt.status) || i === candidateModels.length - 1) {
        break;
      }
    } catch (error) {
      lastNetworkError = error;
      if (i === candidateModels.length - 1) {
        const message = redactSensitiveKey(error instanceof Error ? error.message : String(error), key);
        throw new LocalizedAiRequestError(`Gemini 네트워크 연결 및 CSP/CORS 설정을 확인해주세요: ${message}`, 'settings_ai_network_error', { error: message });
      }
    }
  }
  if (!response) {
    const message = redactSensitiveKey(lastNetworkError instanceof Error ? lastNetworkError.message : String(lastNetworkError), key);
    throw new LocalizedAiRequestError(`Gemini 네트워크 연결 및 CSP/CORS 설정을 확인해주세요: ${message}`, 'settings_ai_network_error', { error: message });
  }
  if (!response.ok) {
    return Response.json({ error: geminiHttpError(response.status) }, { status: response.status });
  }

  const result = await response.json();
  const resultText = result?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof resultText !== 'string') throw new LocalizedAiRequestError('Gemini API 응답에 분석 결과가 없습니다.', 'settings_ai_response_invalid');
  let parsed: unknown;
  try {
    parsed = JSON.parse(resultText);
  } catch {
    throw new LocalizedAiRequestError('Gemini API 응답이 올바른 JSON이 아닙니다.', 'settings_ai_response_invalid');
  }
  if (path === '/api/parse' || path === '/api/parse-assets') {
    if (!Array.isArray(parsed)) throw new LocalizedAiRequestError('Gemini API 응답 형식이 올바르지 않습니다.', 'settings_ai_response_invalid');
    if (path === '/api/parse') {
      if (parsed.some((item) => !item || typeof item !== 'object'
        || typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0)) {
        throw new Error('Gemini API 거래 응답 형식이 올바르지 않습니다.');
      }
      const transactions = parsed.map((item) => {
        const type = typeof item.type === 'string' ? item.type.toUpperCase() : 'EXPENSE';
        return {
          ...item,
          type: ['EXPENSE', 'INCOME', 'TRANSFER'].includes(type) ? type : 'EXPENSE',
          description: item.merchant || item.description || '지출',
        };
      });
      return Response.json({ items: parsed, transactions, source: 'gemini', model: usedModel });
    }
    if (parsed.some((item) => !item || typeof item !== 'object' || typeof item.name !== 'string' || !item.name.trim())) {
      throw new LocalizedAiRequestError('Gemini API 자산 응답 형식이 올바르지 않습니다.', 'settings_ai_response_invalid');
    }
    const assets = parsed.map((item) => ({
      id: generateSecureId('asset'),
      name: String(item.name || '자산').trim(),
      type: ['CARD', 'BANK', 'CASH', 'OTHER'].includes(item.type) ? item.type : 'CARD',
      billingDay: typeof item.billingDay === 'number' && item.billingDay >= 1 && item.billingDay <= 31 ? item.billingDay : undefined,
      enabled: true,
      note: item.note ? String(item.note) : undefined,
    }));
    return Response.json({ assets, source: 'gemini', model: usedModel });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini API 응답 형식이 올바르지 않습니다.');
  }
  if (path === '/api/query-intent') return Response.json({ parameters: parsed, source: 'gemini', model: usedModel });
  const record = parsed as Record<string, unknown>;
  const amount = path === '/api/parse-receipt' ? record.totalAmount : record.currentBalance;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) {
    throw new Error('Gemini API 이미지 분석 금액이 올바르지 않습니다.');
  }
  if (path === '/api/parse-receipt') return Response.json({ receipt: parsed, source: 'gemini', model: usedModel });
  if (typeof record.institution !== 'string' || !record.institution.trim()) {
    throw new Error('Gemini API 금융기관 정보가 올바르지 않습니다.');
  }
  return Response.json({ asset: parsed, source: 'gemini', model: usedModel });
}
