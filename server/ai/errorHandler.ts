export type AiErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_INVALID_API_KEY'
  | 'GEMINI_MODEL_UNAVAILABLE'
  | 'GEMINI_RATE_LIMITED'
  | 'GEMINI_UNAVAILABLE'
  | 'AI_TIMEOUT'
  | 'AI_EMPTY_RESPONSE'
  | 'AI_INVALID_OUTPUT'
  | 'AI_VALIDATION_ERROR'
  | 'AI_RATE_LIMITED'
  | 'AI_PROCESSING_FAILED';

export class AiServiceError extends Error {
  readonly code: AiErrorCode;
  readonly httpStatus: number;
  readonly retryable: boolean;
  readonly userMessage: string;

  constructor(params: {
    code: AiErrorCode;
    httpStatus: number;
    retryable: boolean;
    userMessage: string;
    causeMessage?: string;
  }) {
    super(params.causeMessage ?? params.userMessage);
    this.name = 'AiServiceError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.retryable = params.retryable;
    this.userMessage = params.userMessage;
  }
}

function redactSecretLikeTokens(raw: string): string {
  return raw.replace(/AIza[0-9A-Za-z_-]{15,}/g, '[REDACTED_KEY]');
}

function extractStatusNumber(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const candidate = err as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  if (typeof candidate.code === 'number') return candidate.code;
  return null;
}

export function classifyGeminiError(err: unknown): AiServiceError {
  if (err instanceof AiServiceError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const safeMessage = redactSecretLikeTokens(rawMessage);
  const lower = safeMessage.toLowerCase();
  const status = extractStatusNumber(err);

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    status === 401 ||
    status === 403
  ) {
    return new AiServiceError({
      code: 'GEMINI_INVALID_API_KEY',
      httpStatus: 503,
      retryable: false,
      userMessage:
        'The server-side Gemini API credential was rejected. Verify GEMINI_API_KEY in server configuration.',
      causeMessage: 'Gemini API credential validation failed.',
    });
  }

  if (
    status === 404 ||
    lower.includes('not_found') ||
    (lower.includes('model') && (lower.includes('not found') || lower.includes('unsupported')))
  ) {
    return new AiServiceError({
      code: 'GEMINI_MODEL_UNAVAILABLE',
      httpStatus: 503,
      retryable: false,
      userMessage:
        'The configured Gemini model is unavailable or unsupported for structured JSON generation.',
      causeMessage: 'Configured Gemini model unavailable.',
    });
  }

  if (
    status === 429 ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('quota exceeded') ||
    lower.includes('too many requests')
  ) {
    return new AiServiceError({
      code: 'GEMINI_RATE_LIMITED',
      httpStatus: 429,
      retryable: true,
      userMessage: 'Gemini AI provider rate limit or quota reached. Please wait a moment and retry.',
      causeMessage: 'Gemini rate limit reached.',
    });
  }

  if (
    lower.includes('abort') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    status === 504
  ) {
    return new AiServiceError({
      code: 'AI_TIMEOUT',
      httpStatus: 504,
      retryable: true,
      userMessage: 'The AI processing request timed out before a complete response was received.',
      causeMessage: 'AI processing request timed out.',
    });
  }

  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('enotfound') ||
    lower.includes('fetch failed') ||
    lower.includes('network') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('overloaded')
  ) {
    return new AiServiceError({
      code: 'GEMINI_UNAVAILABLE',
      httpStatus: 503,
      retryable: true,
      userMessage: 'Gemini AI service is temporarily unavailable. Please retry shortly.',
      causeMessage: 'Transient Gemini upstream error.',
    });
  }

  return new AiServiceError({
    code: 'AI_PROCESSING_FAILED',
    httpStatus: 502,
    retryable: false,
    userMessage: 'Unable to complete AI processing due to an unexpected provider response.',
    causeMessage: safeMessage.slice(0, 200),
  });
}

export function createAiErrorResponseBody(err: AiServiceError): {
  error: AiErrorCode;
  message: string;
  retryable: boolean;
} {
  return {
    error: err.code,
    message: err.userMessage,
    retryable: err.retryable,
  };
}
