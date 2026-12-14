import { getServerConfig } from '../config.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export interface AiEngineConfig {
  hasApiKey: boolean;
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitPerMinute: number;
}

export function isGeminiApiKeyConfigured(rawKey?: string): boolean {
  const key = (rawKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getAiEngineConfig(): AiEngineConfig {
  const serverConfig = getServerConfig();
  const rawKey = (process.env.GEMINI_API_KEY ?? '').trim();
  const hasApiKey = isGeminiApiKeyConfigured(rawKey);

  return {
    hasApiKey,
    apiKey: hasApiKey ? rawKey : '',
    model: serverConfig.geminiModel || DEFAULT_GEMINI_MODEL,
    timeoutMs: serverConfig.geminiTimeoutMs,
    maxRetries: serverConfig.geminiMaxRetries,
    rateLimitPerMinute: serverConfig.aiRateLimitPerMinute,
  };
}
