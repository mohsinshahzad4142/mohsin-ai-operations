import { Router, type Response } from 'express';
import { defaultAuditService } from '../lib/auditService.ts';
import {
  getParam,
  isMissingRelationError,
  parsePagination,
} from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import { createAiRateLimitMiddleware } from '../middleware/rateLimitMiddleware.ts';
import {
  defaultOrderValidationWorkflowEngine,
  ValidationWorkflowError,
} from '../validation/workflowEngine.ts';

function sendValidationError(res: Response, err: unknown): void {
  if (err instanceof ValidationWorkflowError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
      ...(err.executionId ? { executionId: err.executionId } : {}),
    });
    return;
  }

  res.status(500).json({
    error: 'VALIDATION_WORKFLOW_ERROR',
    message: 'Unexpected validation workflow failure.',
  });
}

const ALLOWED_WORKFLOW_STATUSES = new Set([
  'Received',
  'Extraction Ready',
  'Validating',
  'Validated',
  'Needs Review',
  'Rejected',
  'Failed',
]);

export function createValidationRouter(
  engine = defaultOrderValidationWorkflowEngine
): Router {
  const router = Router();
  const rateLimit = createAiRateLimitMiddleware();

  router.get(
    '/organizations/:organizationId/workflows/definitions',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);

      try {
        await engine.ensureDefaultWorkflowDefinition({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          allowCreate:
            req.orgRole === 'Owner' || req.orgRole === 'Admin' || req.orgRole === 'Manager',
        });

        const { data, error } = await ctx.supabase
          .from('workflow_definitions')
          .select('*')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: true });

        if (error) {
          if (isMissingRelationError(error)) {
            res.status(503).json({
              error: 'MIGRATIONS_PENDING',
              message:
                'Validation workflow tables have not been migrated yet. Run migration 0008_validation_and_workflows.sql.',
            });
            return;
          }
          res.status(500).json({
            error: 'WORKFLOW_DEFINITIONS_FAILED',
            message: sanitizePublicErrorMessage(error, 'Unable to load workflow definitions.'),
          });
          return;
        }

        res.json({ items: data ?? [] });
      } catch (err) {
        sendValidationError(res, err);
      }
    }
  );

  router.get(
    '/organizations/:organizationId/workflows/executions',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const documentId =
        typeof req.query.documentId === 'string' ? req.query.documentId.trim() : '';

      let query = ctx.supabase
        .from('workflow_executions')
        .select('*', { count: 'exact' })
        .eq('organization_id', organizationId);

      if (status && ALLOWED_WORKFLOW_STATUSES.has(status)) {
        query = query.eq('status', status);
      }
      if (documentId && isValidUuid(documentId)) {
        query = query.eq('document_id', documentId);
      }

      const { data: execRows, error, count } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message:
              'Validation workflow tables have not been migrated yet. Run migration 0008_validation_and_workflows.sql.',
          });
          return;
        }
        res.status(500).json({
          error: 'WORKFLOW_EXECUTIONS_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load workflow executions.'),
        });
        return;
      }

      const executions = execRows ?? [];
      const execIds = executions.map((e) => String(e.id));
      const docIds = Array.from(new Set(executions.map((e) => String(e.document_id))));

      const [docsRes, reportsRes] =
        executions.length > 0
          ? await Promise.all([
              ctx.supabase
                .from('documents')
                .select('id, original_filename, source_type')
                .eq('organization_id', organizationId)
                .in('id', docIds),
              ctx.supabase
                .from('order_validation_reports')
                .select(
                  'workflow_execution_id, overall_status, critical_count, warning_count, info_count, ai_analysis_status'
                )
                .eq('organization_id', organizationId)
                .in('workflow_execution_id', execIds),
            ])
          : [{ data: [] }, { data: [] }];

      const docMap = new Map<string, { filename: string; sourceType: string }>();
      for (const d of docsRes.data ?? []) {
        docMap.set(String(d.id), {
          filename: String(d.original_filename),
          sourceType: String(d.source_type),
        });
      }

      const reportMap = new Map<
        string,
        {
          overall_status: string;
          critical_count: number;
          warning_count: number;
          info_count: number;
          ai_analysis_status: string;
        }
      >();
      for (const r of reportsRes.data ?? []) {
        reportMap.set(String(r.workflow_execution_id), {
          overall_status: String(r.overall_status),
          critical_count: Number(r.critical_count ?? 0),
          warning_count: Number(r.warning_count ?? 0),
          info_count: Number(r.info_count ?? 0),
          ai_analysis_status: String(r.ai_analysis_status ?? 'Skipped'),
        });
      }

      const items = executions.map((exec) => {
        const docMeta = docMap.get(String(exec.document_id));
        const reportMeta = reportMap.get(String(exec.id));
        return {
          ...exec,
          document_filename: docMeta?.filename ?? 'Unknown Document',
          document_source_type: docMeta?.sourceType ?? 'pdf',
          overall_status: reportMeta?.overall_status ?? null,
          critical_count: reportMeta?.critical_count ?? 0,
          warning_count: reportMeta?.warning_count ?? 0,
          info_count: reportMeta?.info_count ?? 0,
          ai_analysis_status: reportMeta?.ai_analysis_status ?? null,
        };
      });

      const total = count ?? 0;
      res.json({
        items,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
  );

  router.get(
    '/organizations/:organizationId/workflows/executions/:executionId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const executionId = getParam(req.params.executionId);

      if (!isValidUuid(executionId)) {
        res.status(400).json({ error: 'INVALID_EXECUTION_ID', message: 'Invalid workflow execution ID.' });
        return;
      }

      const [{ data: execution, error }, { data: steps }, { data: report }] = await Promise.all([
        ctx.supabase
          .from('workflow_executions')
          .select('*')
          .eq('id', executionId)
          .eq('organization_id', organizationId)
          .maybeSingle(),
        ctx.supabase
          .from('workflow_step_logs')
          .select('*')
          .eq('workflow_execution_id', executionId)
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: true }),
        ctx.supabase
          .from('order_validation_reports')
          .select('*')
          .eq('workflow_execution_id', executionId)
          .eq('organization_id', organizationId)
          .maybeSingle(),
      ]);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message:
              'Validation workflow tables have not been migrated yet. Run migration 0008_validation_and_workflows.sql.',
          });
          return;
        }
        res.status(500).json({
          error: 'WORKFLOW_DETAIL_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load workflow execution details.'),
        });
        return;
      }

      if (!execution) {
        res.status(404).json({ error: 'WORKFLOW_EXECUTION_NOT_FOUND', message: 'Workflow execution not found.' });
        return;
      }

      const { data: doc } = await ctx.supabase
        .from('documents')
        .select('id, original_filename, source_type, processing_status')
        .eq('id', String(execution.document_id))
        .eq('organization_id', organizationId)
        .maybeSingle();

      res.json({
        execution,
        steps: steps ?? [],
        report: report ?? null,
        document: doc ?? null,
      });
    }
  );

  router.get(
    '/organizations/:organizationId/documents/:documentId/validation',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const documentId = getParam(req.params.documentId);

      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Invalid document ID.' });
        return;
      }

      try {
        const bundle = await engine.getDocumentValidationBundle({
          supabase: ctx.supabase,
          organizationId,
          documentId,
        });
        res.json(bundle);
      } catch (err) {
        sendValidationError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/documents/:documentId/validate',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    rateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const documentId = getParam(req.params.documentId);

      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Invalid document ID.' });
        return;
      }

      const forceRerun = Boolean((req.body as Record<string, unknown> | undefined)?.forceRerun);

      try {
        const result = await engine.runValidationForDocument({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          documentId,
          forceRerun,
        });
        const report = (result.report ?? {}) as Record<string, unknown>;
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'workflow',
          eventType: 'ORDER_VALIDATION_COMPLETED',
          entityType: 'document',
          entityId: documentId,
          outcome: report.overall_status === 'Rejected' ? 'warning' : 'success',
          summary: `Validation workflow finished with status "${String(report.overall_status ?? 'Completed')}".`,
          metadata: {
            overallStatus: report.overall_status,
            idempotentReplay: result.idempotentReplay,
          },
          correlationId: req.correlationId ?? null,
        });
        res.status(result.idempotentReplay ? 200 : 201).json(result);
      } catch (err) {
        const code = err instanceof ValidationWorkflowError ? err.code : 'VALIDATION_FAILED';
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'workflow',
          eventType: 'ORDER_VALIDATION_FAILED',
          entityType: 'document',
          entityId: documentId,
          outcome: 'failure',
          summary: `Validation workflow failed (${code}).`,
          metadata: { errorCode: code },
          correlationId: req.correlationId ?? null,
        });
        sendValidationError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/workflows/executions/:executionId/retry',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    rateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const executionId = getParam(req.params.executionId);

      if (!isValidUuid(executionId)) {
        res.status(400).json({ error: 'INVALID_EXECUTION_ID', message: 'Invalid workflow execution ID.' });
        return;
      }

      try {
        const result = await engine.retryWorkflowExecution({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          executionId,
        });
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'workflow',
          eventType: 'WORKFLOW_EXECUTION_RETRIED',
          entityType: 'workflow_execution',
          entityId: executionId,
          outcome: 'success',
          summary: `Retried order validation workflow execution ${executionId}.`,
          correlationId: req.correlationId ?? null,
        });
        res.status(201).json(result);
      } catch (err) {
        sendValidationError(res, err);
      }
    }
  );

  return router;
}
