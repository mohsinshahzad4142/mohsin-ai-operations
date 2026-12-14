import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { getAiEngineConfig } from './config.ts';
import { AiServiceError, classifyGeminiError } from './errorHandler.ts';
import type {
  AiGenerateStructuredRequest,
  AiGenerateStructuredResult,
  AiLanguageModelProvider,
} from './types.ts';

function resolveThinkingLevel(level?: 'LOW' | 'MEDIUM' | 'HIGH'): ThinkingLevel | undefined {
  if (level === 'LOW') return ThinkingLevel.LOW;
  if (level === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (level === 'HIGH') return ThinkingLevel.HIGH;
  return undefined;
}

export class GeminiLanguageModelProvider implements AiLanguageModelProvider {
  readonly providerName = 'google-gemini' as const;
  private cachedApiKey = '';
  private client: GoogleGenAI | null = null;

  isConfigured(): boolean {
    return getAiEngineConfig().hasApiKey;
  }

  private getClient(): GoogleGenAI {
    const config = getAiEngineConfig();
    if (!config.hasApiKey || !config.apiKey) {
      throw new AiServiceError({
        code: 'GEMINI_NOT_CONFIGURED',
        httpStatus: 503,
        retryable: false,
        userMessage:
          'Gemini AI is not configured on this server. Set GEMINI_API_KEY in the server environment to enable AI processing.',
      });
    }

    if (!this.client || this.cachedApiKey !== config.apiKey) {
      this.client = new GoogleGenAI({
        apiKey: config.apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      this.cachedApiKey = config.apiKey;
    }

    return this.client;
  }

  async generateStructuredContent(
    request: AiGenerateStructuredRequest
  ): Promise<AiGenerateStructuredResult> {
    const ai = this.getClient();
    const supportsThinkingLevel =
      request.model.startsWith('gemini-3') || request.model.startsWith('gemini-4');
    const resolvedThinkingLevel = supportsThinkingLevel
      ? resolveThinkingLevel(request.thinkingLevel)
      : undefined;

    try {
      const response = await ai.models.generateContent({
        model: request.model,
        contents: request.userPrompt,
        config: {
          systemInstruction: request.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: request.responseSchema,
          ...(resolvedThinkingLevel
            ? { thinkingConfig: { thinkingLevel: resolvedThinkingLevel } }
            : {}),
          ...(request.signal ? { abortSignal: request.signal } : {}),
        },
      });

      const rawText = typeof response.text === 'string' ? response.text.trim() : '';
      if (!rawText) {
        throw new AiServiceError({
          code: 'AI_EMPTY_RESPONSE',
          httpStatus: 502,
          retryable: false,
          userMessage: 'Gemini returned an empty response for this request.',
        });
      }

      const usage = response.usageMetadata;
      const inputTokens =
        typeof usage?.promptTokenCount === 'number' ? usage.promptTokenCount : null;
      const outputTokens =
        typeof usage?.candidatesTokenCount === 'number' ? usage.candidatesTokenCount : null;
      const tokenCountSource =
        inputTokens !== null || outputTokens !== null ? 'provider_reported' : 'unavailable';

      return {
        rawText,
        model: request.model,
        inputTokens,
        outputTokens,
        tokenCountSource,
      };
    } catch (err) {
      throw classifyGeminiError(err);
    }
  }
}

export const defaultGeminiProvider = new GeminiLanguageModelProvider();
