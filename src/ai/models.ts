/**
 * Single source of truth for Gemini model identifiers and failover order.
 */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const FAST_GEMINI_MODEL = 'gemini-3.1-flash-lite';

export const GEMINI_MODEL_OPTIONS = [
  DEFAULT_GEMINI_MODEL,
  FAST_GEMINI_MODEL,
] as const;

export type GeminiModelId = (typeof GEMINI_MODEL_OPTIONS)[number];

/**
 * Returns the preferred model followed by a resilient fallback model
 * when available (matches server and client BYOK failover semantics).
 */
export function getGeminiCandidateModels(preferredModel?: string): string[] {
  const preferred = preferredModel || FAST_GEMINI_MODEL;
  if (preferred === FAST_GEMINI_MODEL) {
    return [FAST_GEMINI_MODEL, DEFAULT_GEMINI_MODEL];
  }
  return [preferred, FAST_GEMINI_MODEL];
}

export function isRetryableGeminiStatus(status: number | undefined): boolean {
  return status === 503 || status === 429 || status === 404 || status === 500;
}

/**
 * Removes a leading data:image/...;base64, prefix from an image payload.
 */
export function stripImageDataUrlPrefix(image: string): string {
  return image.replace(/^data:image\/\w+;base64,/, '');
}
