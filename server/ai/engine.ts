import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getAiEngineConfig, type AiEngineConfig } from './config.ts';
import { AiServiceError, classifyGeminiError } from './errorHandler.ts';
import { defaultGeminiProvider } from './geminiClient.ts';
import { buildSystemInstruction, buildUserPromptPayload } from './prompts.ts';
import { STRUCTURED_AI_RESPONSE_SCHEMA } from './schemas.ts';
import type {
  AiAnalysisCategory,
  AiChatTurn,
  AiLanguageModelProvider,
  AiOrganizationContext,
  AiUsageMetadataSummary,
  AiUsageTracker,
  StructuredAiBusinessResponse,
} from './types.ts';
import { defaultAiUsageTracker } from './usageTracker.ts';
import { parseAndValidateStructuredResponse } from './validator.ts';

export interface AiEngineExecuteRequest {
  organizationId: string;
  userId: string;
  category: AiAnalysisCategory;
  requestType: AiAnalysisCategory | 'chat';
  prompt: string;
  history?: AiChatTurn[];
  organizationContext?: AiOrganizationContext | null;
  correlationId?: string | null;
  supabase?: SupabaseClient;
}

export interface AiEngineExecuteResult {
  result: StructuredAiBusinessResponse;
  usage: AiUsageMetadataSummary;
  usedOrganizationContext: boolean;
}

export interface AiProcessingEngineOptions {
  provider?: AiLanguageModelProvider;
  usageTracker?: AiUsageTracker;
  getConfig?: () => AiEngineConfig;
  retryDelayBaseMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiProcessingEngine {
  private readonly provider: AiLanguageModelProvider;
  private readonly usageTracker: AiUsageTracker;
  private readonly getConfig: () => AiEngineConfig;
  private readonly retryDelayBaseMs: number;

  constructor(options: AiProcessingEngineOptions = {}) {
    this.provider = options.provider ?? defaultGeminiProvider;
    this.usageTracker = options.usageTracker ?? defaultAiUsageTracker;
    this.getConfig = options.getConfig ?? getAiEngineConfig;
    this.retryDelayBaseMs = options.retryDelayBaseMs ?? 350;
  }

  getStatusConfig(): {
    configured: boolean;
    model: string;
    provider: 'google-gemini';
    timeoutMs: number;
    rateLimitPerMinute: number;
  } {
    const config = this.getConfig();
    return {
      configured: this.provider.isConfigured(),
      model: config.model,
      provider: this.provider.providerName,
      timeoutMs: config.timeoutMs,
      rateLimitPerMinute: config.rateLimitPerMinute,
    };
  }

  async listRecentUsage(
    organizationId: string,
    limit: number,
    supabase?: SupabaseClient
  ): Promise<AiUsageMetadataSummary[]> {
    return this.usageTracker.listRecentUsage(organizationId, limit, supabase);
  }

  private async runAttemptWithTimeout(params: {
    model: string;
    systemInstruction: string;
    userPrompt: string;
    timeoutMs: number;
  }) {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new AiServiceError({
              code: 'AI_TIMEOUT',
              httpStatus: 504,
              retryable: true,
              userMessage: `AI request exceeded the ${Math.round(params.timeoutMs / 1000)}s server timeout.`,
            })
          );
        }, params.timeoutMs);
      });

      return await Promise.race([
        this.provider.generateStructuredContent({
          model: params.model,
          systemInstruction: params.systemInstruction,
          userPrompt: params.userPrompt,
          responseSchema: STRUCTURED_AI_RESPONSE_SCHEMA,
          signal: controller.signal,
        }),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async process(request: AiEngineExecuteRequest): Promise<AiEngineExecuteResult> {
    const config = this.getConfig();
    const requestId = randomUUID();
    const startedAtMs = Date.now();
    const timestamp = new Date(startedAtMs).toISOString();

    if (!this.provider.isConfigured()) {
      const notConfiguredError = new AiServiceError({
        code: 'GEMINI_NOT_CONFIGURED',
        httpStatus: 503,
        retryable: false,
        userMessage:
          'Gemini AI is not configured on this server. Set GEMINI_API_KEY in server environment variables to enable AI processing.',
      });

      await this.usageTracker.recordUsage(
        {
          requestId,
          organizationId: request.organizationId,
          userId: request.userId,
          provider: this.provider.providerName,
          modelName: config.model,
          requestType: request.requestType,
          inputTokens: null,
          outputTokens: null,
          tokenCountSource: 'unavailable',
          requestStatus: 'error',
          errorCode: notConfiguredError.code,
          durationMs: Math.max(0, Date.now() - startedAtMs),
          correlationId: request.correlationId ?? null,
          createdAt: timestamp,
        },
        request.supabase
      );

      throw notConfiguredError;
    }

    const systemInstruction = buildSystemInstruction(request.category);
    const userPrompt = buildUserPromptPayload({
      category: request.category,
      prompt: request.prompt,
      history: request.history,
      organizationContext: request.organizationContext,
    });

    const maxAttempts = 1 + Math.max(0, config.maxRetries);
    let lastError: AiServiceError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const providerResult = await this.runAttemptWithTimeout({
          model: config.model,
          systemInstruction,
          userPrompt,
          timeoutMs: config.timeoutMs,
        });

        const structured = parseAndValidateStructuredResponse({
          rawText: providerResult.rawText,
          requestedCategory: request.category,
          organizationContext: request.organizationContext,
        });

        const durationMs = Math.max(0, Date.now() - startedAtMs);
        const usage: AiUsageMetadataSummary = {
          requestId,
          model: providerResult.model,
          requestType: request.requestType,
          inputTokens: providerResult.inputTokens,
          outputTokens: providerResult.outputTokens,
          tokenCountSource: providerResult.tokenCountSource,
          status: 'success',
          durationMs,
          correlationId: request.correlationId ?? null,
          timestamp,
        };

        await this.usageTracker.recordUsage(
          {
            requestId,
            organizationId: request.organizationId,
            userId: request.userId,
            provider: this.provider.providerName,
            modelName: providerResult.model,
            requestType: request.requestType,
            inputTokens: providerResult.inputTokens,
            outputTokens: providerResult.outputTokens,
            tokenCountSource: providerResult.tokenCountSource,
            requestStatus: 'success',
            errorCode: null,
            durationMs,
            correlationId: request.correlationId ?? null,
            createdAt: timestamp,
          },
          request.supabase
        );

        return {
          result: structured,
          usage,
          usedOrganizationContext: Boolean(request.organizationContext),
        };
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastError = classified;
        if (!classified.retryable || attempt >= maxAttempts) {
          break;
        }
        const delayMs = this.retryDelayBaseMs * Math.pow(2, attempt - 1);
        await sleep(delayMs);
      }
    }

    const finalError =
      lastError ??
      new AiServiceError({
        code: 'AI_PROCESSING_FAILED',
        httpStatus: 502,
        retryable: false,
        userMessage: 'AI processing failed unexpectedly.',
      });

    await this.usageTracker.recordUsage(
      {
        requestId,
        organizationId: request.organizationId,
        userId: request.userId,
        provider: this.provider.providerName,
        modelName: config.model,
        requestType: request.requestType,
        inputTokens: null,
        outputTokens: null,
        tokenCountSource: 'unavailable',
        requestStatus: 'error',
        errorCode: finalError.code,
        durationMs: Math.max(0, Date.now() - startedAtMs),
        correlationId: request.correlationId ?? null,
        createdAt: timestamp,
      },
      request.supabase
    );

    throw finalError;
  }
}

export const defaultAiProcessingEngine = new AiProcessingEngine();
