import { randomUUID } from 'node:crypto';
import type { NextFunction, Response } from 'express';
import { getAiEngineConfig } from '../ai/config.ts';
import { defaultAiUsageTracker } from '../ai/usageTracker.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { getParam } from '../lib/businessValidation.ts';
import { isValidUuid, type RequestWithAuth } from './authMiddleware.ts';

export interface SlidingWindowRateLimiterOptions {
  windowMs?: number;
  getLimit?: () => number;
}

export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly getLimit: () => number;
  private readonly timestampsByKey = new Map<string, number[]>();

  constructor(options: SlidingWindowRateLimiterOptions = {}) {
    this.windowMs = options.windowMs ?? 60_000;
    this.getLimit = options.getLimit ?? (() => getAiEngineConfig().rateLimitPerMinute);
  }

  check(key: string, now = Date.now()): {
    allowed: boolean;
    limit: number;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const limit = Math.max(1, this.getLimit());
    const cutoff = now - this.windowMs;
    const history = (this.timestampsByKey.get(key) ?? []).filter((ts) => ts > cutoff);

    if (history.length >= limit) {
      const oldest = history[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      this.timestampsByKey.set(key, history);
      return {
        allowed: false,
        limit,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    history.push(now);
    this.timestampsByKey.set(key, history);

    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - history.length),
      retryAfterSeconds: 0,
    };
  }
}

function inferAiRequestType(path: string):
  | 'chat'
  | 'order_extraction'
  | 'order_validation'
  | 'inventory_analysis'
  | 'operation_summary' {
  if (path.includes('/documents/')) return 'order_extraction';
  if (path.includes('/validate') || path.includes('/workflows/')) return 'order_validation';
  if (path.includes('/inventory-analysis')) return 'inventory_analysis';
  if (path.includes('/extract-order-intent')) return 'order_extraction';
  if (path.includes('/ai/chat')) return 'chat';
  return 'operation_summary';
}

export function createAiRateLimitMiddleware(limiter = new SlidingWindowRateLimiter()) {
  return (req: RequestWithAuth, res: Response, next: NextFunction): void => {
    const userId = req.authContext?.user.id ?? req.ip ?? 'anonymous';
    const organizationId = getParam(req.params.organizationId) || 'global';
    const result = limiter.check(`${userId}:${organizationId}`);

    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));

      if (req.authContext && isValidUuid(organizationId)) {
        const aiConfig = getAiEngineConfig();
        const requestType = inferAiRequestType(req.originalUrl || req.path);
        void defaultAiUsageTracker.recordUsage(
          {
            requestId: randomUUID(),
            organizationId,
            userId: req.authContext.user.id,
            provider: 'google-gemini',
            modelName: aiConfig.model,
            requestType,
            inputTokens: null,
            outputTokens: null,
            tokenCountSource: 'unavailable',
            requestStatus: 'error',
            errorCode: 'AI_RATE_LIMITED',
            durationMs: 0,
            correlationId: req.correlationId ?? null,
            createdAt: new Date().toISOString(),
          },
          req.authContext.supabase
        );
        void defaultAuditService.recordEvent({
          supabase: req.authContext.supabase,
          organizationId,
          actorUserId: req.authContext.user.id,
          actorRole: req.orgRole ?? null,
          category: 'security',
          eventType: 'AI_RATE_LIMITED',
          entityType: 'ai_endpoint',
          entityId: requestType,
          outcome: 'warning',
          summary: `Rate limit reached (${result.limit} req/min) on ${requestType} endpoint.`,
          metadata: {
            limitPerMinute: result.limit,
            retryAfterSeconds: result.retryAfterSeconds,
          },
          correlationId: req.correlationId ?? null,
        });
      }

      res.status(429).json({
        error: 'AI_RATE_LIMITED',
        message: `AI request rate limit exceeded (${result.limit} requests per minute). Try again in ${result.retryAfterSeconds}s.`,
        retryable: true,
      });
      return;
    }

    next();
  };
}

export function createStandardRateLimitMiddleware(options?: {
  limitPerMinute?: number;
  errorCode?: string;
}) {
  const limitPerMinute = options?.limitPerMinute ?? 30;
  const errorCode = options?.errorCode ?? 'RATE_LIMITED';
  const limiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    getLimit: () => limitPerMinute,
  });

  return (req: RequestWithAuth, res: Response, next: NextFunction): void => {
    const actorKey = req.authContext?.user.id ?? req.ip ?? 'anonymous';
    const routeKey = req.baseUrl + (req.route?.path ?? req.path);
    const result = limiter.check(`${actorKey}:${routeKey}`);

    res.setHeader('X-RateLimit-Limit', String(result.limit));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error: errorCode,
        message: `Too many requests. Try again in ${result.retryAfterSeconds}s.`,
        retryable: true,
      });
      return;
    }

    next();
  };
}

