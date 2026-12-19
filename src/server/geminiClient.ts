import { GoogleGenAI } from '@google/genai';
import {
  FAST_GEMINI_MODEL,
  getGeminiCandidateModels,
  isRetryableGeminiStatus,
} from '../ai/models';

/**
 * Resilient Gemini content generation with multi-model failover.
 * Prefers fast and cost-effective gemini-3.1-flash-lite, with automated fallback to gemini-3.8-flash.
 */
export async function generateGeminiWithResilience(
  ai: GoogleGenAI,
  params: {
    model?: string;
    contents: any;
    config?: any;
  }
) {
  const candidateModels = getGeminiCandidateModels(params.model || FAST_GEMINI_MODEL);

  let lastError: unknown;
  for (const model of candidateModels) {
    try {
      return await ai.models.generateContent({
        ...params,
        model,
      });
    } catch (err: any) {
      lastError = err;
      if (isRetryableGeminiStatus(err?.status)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

export function createGeminiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' }
    }
  });
}
