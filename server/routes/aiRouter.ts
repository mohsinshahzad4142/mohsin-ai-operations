import { Router, type Response } from 'express';
import { fetchAuthorizedOrganizationAiContext } from '../ai/contextService.ts';
import { AiProcessingEngine, defaultAiProcessingEngine } from '../ai/engine.ts';
import { classifyGeminiError, createAiErrorResponseBody } from '../ai/errorHandler.ts';
import type { AiAnalysisCategory, AiChatTurn } from '../ai/types.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { getParam } from '../lib/businessValidation.ts';
import {
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import {
  createAiRateLimitMiddleware,
  SlidingWindowRateLimiter,
} from '../middleware/rateLimitMiddleware.ts';

const VALID_CATEGORIES = new Set<AiAnalysisCategory>([
  'general_assistance',
  'order_extraction',
  'product_identification',
  'customer_analysis',
  'inventory_analysis',
  'operation_summary',
]);

const MAX_PROMPT_LENGTH = 8000;
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_TURN_LENGTH = 4000;

export interface AiRouterDependencies {
  engine?: AiProcessingEngine;
  rateLimiter?: SlidingWindowRateLimiter;
}

function validateHistory(rawHistory: unknown): { error?: string; history: AiChatTurn[] } {
  if (rawHistory === undefined || rawHistory === null) {
    return { history: [] };
  }
  if (!Array.isArray(rawHistory)) {
    return { error: 'history must be an array of conversation turns.', history: [] };
  }
  if (rawHistory.length > MAX_HISTORY_TURNS) {
    return {
      error: `history cannot exceed ${MAX_HISTORY_TURNS} turns per request.`,
      history: [],
    };
  }

  const turns: AiChatTurn[] = [];
  for (const entry of rawHistory) {
    if (!entry || typeof entry !== 'object') {
      return { error: 'Each history turn must be an object with role and content.', history: [] };
    }
    const obj = entry as Record<string, unknown>;
    const role = obj.role;
    const content = typeof obj.content === 'string' ? obj.content.trim() : '';
    if (role !== 'user' && role !== 'assistant') {
      return { error: 'History turn role must be "user" or "assistant".', history: [] };
    }
    if (!content || content.length > MAX_HISTORY_TURN_LENGTH) {
      return {
        error: `History turn content must be 1 to ${MAX_HISTORY_TURN_LENGTH} characters.`,
        history: [],
      };
    }
    turns.push({ role, content });
  }

  return { history: turns };
}

function validatePromptInput(
  body: Record<string, unknown>,
  options: { required: boolean; defaultPrompt?: string }
): { error?: string; prompt: string } {
  const raw =
    typeof body.prompt === 'string'
      ? body.prompt
      : typeof body.text === 'string'
        ? body.text
        : '';
  const trimmed = raw.trim();

  if (!trimmed) {
    if (options.required) {
      return {
        error: 'A non-empty prompt or business text input is required.',
        prompt: '',
      };
    }
    return { prompt: options.defaultPrompt ?? '' };
  }

  if (trimmed.length > MAX_PROMPT_LENGTH) {
    return {
      error: `Input exceeds maximum length of ${MAX_PROMPT_LENGTH} characters.`,
      prompt: '',
    };
  }

  return { prompt: trimmed };
}

function parseCategory(
  rawCategory: unknown,
  fallback: AiAnalysisCategory
): { error?: string; category: AiAnalysisCategory } {
  if (rawCategory === undefined || rawCategory === null || rawCategory === '') {
    return { category: fallback };
  }
  if (typeof rawCategory !== 'string' || !VALID_CATEGORIES.has(rawCategory as AiAnalysisCategory)) {
    return {
      error:
        'Invalid analysis category. Supported values: general_assistance, order_extraction, product_identification, customer_analysis, inventory_analysis, operation_summary.',
      category: fallback,
    };
  }
  return { category: rawCategory as AiAnalysisCategory };
}

function handleAiRouteError(res: Response, err: unknown): void {
  const classified = classifyGeminiError(err);
  res.status(classified.httpStatus).json(createAiErrorResponseBody(classified));
}

export function createAiRouter(deps: AiRouterDependencies = {}): Router {
  const router = Router();
  const engine = deps.engine ?? defaultAiProcessingEngine;
  const rateLimitMiddleware = createAiRateLimitMiddleware(deps.rateLimiter);

  router.get(
    '/organizations/:organizationId/ai/status',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const status = engine.getStatusConfig();
      const recentUsage = await engine.listRecentUsage(organizationId, 10, ctx.supabase);

      res.json({
        configured: status.configured,
        model: status.model,
        provider: status.provider,
        timeoutMs: status.timeoutMs,
        rateLimitPerMinute: status.rateLimitPerMinute,
        message: status.configured
          ? 'Server-side Gemini AI engine is active and scoped to your organization.'
          : 'GEMINI_API_KEY is not configured on the server. Configure GEMINI_API_KEY to enable AI processing.',
        recentUsage,
      });
    }
  );

  router.post(
    '/organizations/:organizationId/ai/chat',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    rateLimitMiddleware,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx || !req.orgRole) return;

      const organizationId = getParam(req.params.organizationId);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const promptCheck = validatePromptInput(body, { required: true });
      if (promptCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: promptCheck.error });
        return;
      }

      const categoryCheck = parseCategory(body.category, 'general_assistance');
      if (categoryCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: categoryCheck.error });
        return;
      }

      const historyCheck = validateHistory(body.history);
      if (historyCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: historyCheck.error });
        return;
      }

      const includeContext = body.includeOrganizationContext !== false;

      try {
        const organizationContext = includeContext
          ? await fetchAuthorizedOrganizationAiContext({
              supabase: ctx.supabase,
              organizationId,
              role: req.orgRole,
            })
          : null;

        const output = await engine.process({
          organizationId,
          userId: ctx.user.id,
          category: categoryCheck.category,
          requestType: 'chat',
          prompt: promptCheck.prompt,
          history: historyCheck.history,
          organizationContext,
          correlationId: req.correlationId ?? null,
          supabase: ctx.supabase,
        });

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole,
          category: 'ai',
          eventType: 'AI_CHAT_COMPLETED',
          entityType: 'ai_request',
          entityId: output.usage.requestId,
          outcome: 'success',
          summary: `Completed AI assistant query (${categoryCheck.category}) using ${output.usage.model}.`,
          metadata: {
            model: output.usage.model,
            durationMs: output.usage.durationMs ?? null,
          },
          correlationId: req.correlationId ?? null,
        });

        res.json(output);
      } catch (err) {
        const classified = classifyGeminiError(err);
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole,
          category: 'ai',
          eventType: 'AI_CHAT_FAILED',
          entityType: 'ai_request',
          outcome: 'failure',
          summary: `AI assistant query failed (${classified.code}).`,
          metadata: { errorCode: classified.code },
          correlationId: req.correlationId ?? null,
        });
        handleAiRouteError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/ai/analyze',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    rateLimitMiddleware,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx || !req.orgRole) return;

      const organizationId = getParam(req.params.organizationId);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const promptCheck = validatePromptInput(body, { required: true });
      if (promptCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: promptCheck.error });
        return;
      }

      const categoryCheck = parseCategory(body.category, 'operation_summary');
      if (categoryCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: categoryCheck.error });
        return;
      }

      const includeContext = body.includeOrganizationContext !== false;

      try {
        const organizationContext = includeContext
          ? await fetchAuthorizedOrganizationAiContext({
              supabase: ctx.supabase,
              organizationId,
              role: req.orgRole,
            })
          : null;

        const output = await engine.process({
          organizationId,
          userId: ctx.user.id,
          category: categoryCheck.category,
          requestType: categoryCheck.category,
          prompt: promptCheck.prompt,
          organizationContext,
          correlationId: req.correlationId ?? null,
          supabase: ctx.supabase,
        });

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole,
          category: 'ai',
          eventType: 'AI_ANALYSIS_COMPLETED',
          entityType: 'ai_request',
          entityId: output.usage.requestId,
          outcome: 'success',
          summary: `Completed AI analysis (${categoryCheck.category}) using ${output.usage.model}.`,
          metadata: { model: output.usage.model, durationMs: output.usage.durationMs ?? null },
          correlationId: req.correlationId ?? null,
        });

        res.json(output);
      } catch (err) {
        handleAiRouteError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/ai/extract-order-intent',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    rateLimitMiddleware,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx || !req.orgRole) return;

      const organizationId = getParam(req.params.organizationId);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const promptCheck = validatePromptInput(body, { required: true });
      if (promptCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: promptCheck.error });
        return;
      }

      const includeContext = body.includeOrganizationContext !== false;

      try {
        const organizationContext = includeContext
          ? await fetchAuthorizedOrganizationAiContext({
              supabase: ctx.supabase,
              organizationId,
              role: req.orgRole,
            })
          : null;

        const output = await engine.process({
          organizationId,
          userId: ctx.user.id,
          category: 'order_extraction',
          requestType: 'order_extraction',
          prompt: promptCheck.prompt,
          organizationContext,
          correlationId: req.correlationId ?? null,
          supabase: ctx.supabase,
        });

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole,
          category: 'ai',
          eventType: 'AI_ORDER_INTENT_EXTRACTED',
          entityType: 'ai_request',
          entityId: output.usage.requestId,
          outcome: 'success',
          summary: `Completed AI order-intent analysis using ${output.usage.model}.`,
          metadata: { model: output.usage.model, durationMs: output.usage.durationMs ?? null },
          correlationId: req.correlationId ?? null,
        });

        res.json(output);
      } catch (err) {
        handleAiRouteError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/ai/inventory-analysis',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    rateLimitMiddleware,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx || !req.orgRole) return;

      const organizationId = getParam(req.params.organizationId);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const promptCheck = validatePromptInput(body, {
        required: false,
        defaultPrompt:
          'Analyze current organization inventory levels, reserved stock, low-stock alerts, and replenishment priorities strictly from the catalog snapshot.',
      });
      if (promptCheck.error) {
        res.status(400).json({ error: 'AI_VALIDATION_ERROR', message: promptCheck.error });
        return;
      }

      try {
        const organizationContext = await fetchAuthorizedOrganizationAiContext({
          supabase: ctx.supabase,
          organizationId,
          role: req.orgRole,
        });

        const output = await engine.process({
          organizationId,
          userId: ctx.user.id,
          category: 'inventory_analysis',
          requestType: 'inventory_analysis',
          prompt: promptCheck.prompt,
          organizationContext,
          correlationId: req.correlationId ?? null,
          supabase: ctx.supabase,
        });

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole,
          category: 'ai',
          eventType: 'AI_INVENTORY_ANALYSIS_COMPLETED',
          entityType: 'ai_request',
          entityId: output.usage.requestId,
          outcome: 'success',
          summary: `Completed AI inventory analysis using ${output.usage.model}.`,
          metadata: { model: output.usage.model, durationMs: output.usage.durationMs ?? null },
          correlationId: req.correlationId ?? null,
        });

        res.json(output);
      } catch (err) {
        handleAiRouteError(res, err);
      }
    }
  );

  return router;
}
