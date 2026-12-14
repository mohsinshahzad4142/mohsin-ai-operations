import { Router, type Response } from 'express';
import {
  ApprovalServiceError,
  ApprovalWorkflowService,
  defaultApprovalWorkflowService,
} from '../automation/approvalService.ts';
import {
  AutomationExecutionError,
  ControlledOrderExecutionEngine,
  defaultControlledOrderExecutionEngine,
} from '../automation/executionEngine.ts';
import {
  ensureDefaultAutomationActions,
  getOrganizationApprovalPolicy,
  resolveEffectiveApprovalPermissions,
  updateOrganizationApprovalPolicy,
} from '../automation/policyService.ts';
import type { ApprovalPriority, BackorderPolicy } from '../automation/types.ts';
import {
  getParam,
  isMissingRelationError,
  parsePagination,
} from '../lib/businessValidation.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import { createAiRateLimitMiddleware } from '../middleware/rateLimitMiddleware.ts';

function sendApprovalError(res: Response, err: unknown): void {
  if (err instanceof ApprovalServiceError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  if (err instanceof AutomationExecutionError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
      ...(err.executionId ? { executionId: err.executionId } : {}),
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  res.status(500).json({
    error: 'APPROVAL_WORKFLOW_ERROR',
    message: 'Unexpected approval service failure.',
  });
}

export interface ApprovalsRouterDependencies {
  approvalService?: ApprovalWorkflowService;
  executionEngine?: ControlledOrderExecutionEngine;
}

export function createApprovalsRouter(
  deps: ApprovalsRouterDependencies = {}
): Router {
  const router = Router();
  const approvalService = deps.approvalService ?? defaultApprovalWorkflowService;
  const executionEngine = deps.executionEngine ?? defaultControlledOrderExecutionEngine;
  const mutationRateLimit = createAiRateLimitMiddleware();

  router.get(
    '/organizations/:organizationId/approvals/policy',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);

      try {
        const policy = await getOrganizationApprovalPolicy(ctx.supabase, organizationId);
        const permissions = resolveEffectiveApprovalPermissions(role, policy);
        res.json({ policy, permissions });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.patch(
    '/organizations/:organizationId/approvals/policy',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const backorderPolicyRaw = body.backorderPolicy;
      if (
        backorderPolicyRaw !== undefined &&
        backorderPolicyRaw !== 'Block' &&
        backorderPolicyRaw !== 'Allow Pending Without Reservation'
      ) {
        res.status(400).json({
          error: 'INVALID_BACKORDER_POLICY',
          message: 'backorderPolicy must be "Block" or "Allow Pending Without Reservation".',
        });
        return;
      }

      let dualControlAmount: number | null | undefined = undefined;
      if (body.requireDualControlAboveAmount !== undefined) {
        if (body.requireDualControlAboveAmount === null || body.requireDualControlAboveAmount === '') {
          dualControlAmount = null;
        } else {
          const parsed = Number(body.requireDualControlAboveAmount);
          if (!Number.isFinite(parsed) || parsed < 0) {
            res.status(400).json({
              error: 'INVALID_THRESHOLD',
              message: 'Dual control amount threshold must be a non-negative number.',
            });
            return;
          }
          dualControlAmount = Math.round(parsed * 100) / 100;
        }
      }

      try {
        const policy = await updateOrganizationApprovalPolicy({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          allowManagerApproval:
            body.allowManagerApproval !== undefined
              ? Boolean(body.allowManagerApproval)
              : undefined,
          allowMemberApproval:
            body.allowMemberApproval !== undefined ? Boolean(body.allowMemberApproval) : undefined,
          requireDualControlAboveAmount: dualControlAmount,
          reserveStockOnExecution:
            body.reserveStockOnExecution !== undefined
              ? Boolean(body.reserveStockOnExecution)
              : undefined,
          backorderPolicy: backorderPolicyRaw as BackorderPolicy | undefined,
        });
        const permissions = resolveEffectiveApprovalPermissions(role, policy);
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'security',
          eventType: 'APPROVAL_POLICY_UPDATED',
          entityType: 'organization_approval_policy',
          entityId: organizationId,
          outcome: 'success',
          summary: 'Updated organization approval and automation execution policy.',
          metadata: {
            allowManagerApproval: policy.allow_manager_approval,
            allowMemberApproval: policy.allow_member_approval,
            reserveStockOnExecution: policy.reserve_stock_on_execution,
            backorderPolicy: policy.backorder_policy,
          },
          correlationId: req.correlationId ?? null,
        });
        res.json({ policy, permissions });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.get(
    '/organizations/:organizationId/automation/actions',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);

      try {
        const items = await ensureDefaultAutomationActions({
          supabase: ctx.supabase,
          organizationId,
          allowCreate:
            req.orgRole === 'Owner' || req.orgRole === 'Admin' || req.orgRole === 'Manager',
        });
        res.json({ items });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.get(
    '/organizations/:organizationId/automation/executions',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';

      let query = ctx.supabase
        .from('automation_executions')
        .select(
          '*, approval:approval_requests(id, order_reference, customer_name_snapshot, status, execution_state, estimated_total, currency, approved_order_id, document:documents(original_filename, source_type))',
          { count: 'exact' }
        )
        .eq('organization_id', organizationId);

      if (
        status &&
        ['Queued', 'In Progress', 'Completed', 'Failed', 'Blocked'].includes(status)
      ) {
        query = query.eq('status', status);
      }

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message:
              'Part 8 automation tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.',
          });
          return;
        }
        res.status(500).json({
          error: 'AUTOMATION_EXECUTIONS_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load automation executions.'),
        });
        return;
      }

      const execIds = (data ?? []).map((e) => String(e.id));
      const { data: records } =
        execIds.length > 0
          ? await ctx.supabase
              .from('order_execution_records')
              .select('automation_execution_id, order_id, email_delivery_status, order:orders(id, order_number, status, total_amount, currency)')
              .eq('organization_id', organizationId)
              .in('automation_execution_id', execIds)
          : { data: [] };

      const recordMap = new Map<string, Record<string, unknown>>();
      for (const rec of records ?? []) {
        recordMap.set(String(rec.automation_execution_id), rec as Record<string, unknown>);
      }

      const items = (data ?? []).map((exec) => ({
        ...exec,
        order_execution_record: recordMap.get(String(exec.id)) ?? null,
      }));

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

  router.post(
    '/organizations/:organizationId/automation/executions/:executionId/retry',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    mutationRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const executionId = getParam(req.params.executionId);

      if (!isValidUuid(executionId)) {
        res.status(400).json({ error: 'INVALID_EXECUTION_ID', message: 'Invalid execution ID.' });
        return;
      }

      try {
        const result = await executionEngine.retryFailedExecution({
          supabase: ctx.supabase,
          organizationId,
          executionId,
          userId: ctx.user.id,
          userRole: role,
        });
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'automation',
          eventType: 'AUTOMATION_EXECUTION_RETRIED',
          entityType: 'automation_execution',
          entityId: executionId,
          outcome: 'success',
          summary: `Retried post-approval automation execution ${executionId}.`,
          metadata: { idempotentReplay: result.idempotentReplay },
          correlationId: req.correlationId ?? null,
        });
        res.status(result.idempotentReplay ? 200 : 201).json(result);
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.get(
    '/organizations/:organizationId/approvals',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);

      try {
        const policy = await getOrganizationApprovalPolicy(ctx.supabase, organizationId);
        const permissions = resolveEffectiveApprovalPermissions(role, policy);
        const result = await approvalService.listApprovalRequests({
          supabase: ctx.supabase,
          organizationId,
          status: typeof req.query.status === 'string' ? req.query.status.trim() : undefined,
          customerId:
            typeof req.query.customerId === 'string' ? req.query.customerId.trim() : undefined,
          assignedReviewerId:
            typeof req.query.assignedReviewerId === 'string'
              ? req.query.assignedReviewerId.trim()
              : undefined,
          dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : undefined,
          dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : undefined,
          search: typeof req.query.search === 'string' ? req.query.search : undefined,
          page,
          pageSize,
          from,
          to,
        });

        res.json({
          ...result,
          permissions,
          policy,
        });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/approvals/submit',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    mutationRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);

      const body = (req.body ?? {}) as Record<string, unknown>;
      const documentId = typeof body.documentId === 'string' ? body.documentId.trim() : '';
      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Valid documentId is required.' });
        return;
      }

      const priorityRaw =
        body.priority === 'High' || body.priority === 'Urgent' || body.priority === 'Normal'
          ? (body.priority as ApprovalPriority)
          : undefined;
      const assignedReviewerId =
        typeof body.assignedReviewerId === 'string' && isValidUuid(body.assignedReviewerId.trim())
          ? body.assignedReviewerId.trim()
          : null;
      const note = typeof body.note === 'string' ? body.note : null;

      try {
        const result = await approvalService.submitDocumentForApproval({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          userRole: role,
          documentId,
          priority: priorityRaw,
          assignedReviewerId,
          note,
        });
        if (!result.alreadySubmitted) {
          void defaultAuditService.recordEvent({
            supabase: ctx.supabase,
            organizationId,
            actorUserId: ctx.user.id,
            actorRole: role,
            category: 'approval',
            eventType: 'APPROVAL_SUBMITTED',
            entityType: 'approval_request',
            entityId: String((result.approval as { id?: string } | undefined)?.id ?? documentId),
            outcome: 'success',
            summary: `Submitted document ${documentId.slice(0, 8)} for human approval review.`,
            metadata: { documentId, priority: priorityRaw ?? 'Normal' },
            correlationId: req.correlationId ?? null,
          });
        }
        res.status(result.alreadySubmitted ? 200 : 201).json(result);
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.get(
    '/organizations/:organizationId/approvals/:approvalId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      try {
        const detail = await approvalService.getApprovalDetail({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userRole: role,
        });
        res.json(detail);
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.patch(
    '/organizations/:organizationId/approvals/:approvalId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    mutationRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawItems = Array.isArray(body.items) ? body.items : [];
      const items = rawItems.map((raw) => {
        const item = (raw ?? {}) as Record<string, unknown>;
        return {
          productId:
            typeof item.productId === 'string' && isValidUuid(item.productId.trim())
              ? item.productId.trim()
              : null,
          productName:
            typeof item.productName === 'string' ? item.productName.trim().slice(0, 150) : 'Item',
          sku: typeof item.sku === 'string' ? item.sku.trim().slice(0, 60) : null,
          quantity: Number(item.quantity),
          unit: typeof item.unit === 'string' ? item.unit.trim().slice(0, 30) : null,
          unitPrice:
            item.unitPrice === null || item.unitPrice === undefined || item.unitPrice === ''
              ? null
              : Number(item.unitPrice),
          sourceText: typeof item.sourceText === 'string' ? item.sourceText.slice(0, 400) : null,
          pageNumber: typeof item.pageNumber === 'number' ? item.pageNumber : null,
        };
      });

      const customerId =
        typeof body.customerId === 'string' && isValidUuid(body.customerId.trim())
          ? body.customerId.trim()
          : null;
      const assignedReviewerId =
        body.assignedReviewerId === null
          ? null
          : typeof body.assignedReviewerId === 'string' && isValidUuid(body.assignedReviewerId.trim())
            ? body.assignedReviewerId.trim()
            : undefined;
      const priority =
        body.priority === 'Normal' || body.priority === 'High' || body.priority === 'Urgent'
          ? (body.priority as ApprovalPriority)
          : undefined;

      try {
        const result = await approvalService.editApprovalProposal({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userId: ctx.user.id,
          userEmail: ctx.user.email ?? null,
          userRole: role,
          edits: {
            customerId,
            orderReference:
              typeof body.orderReference === 'string' ? body.orderReference.slice(0, 80) : null,
            expectedDeliveryDate:
              typeof body.expectedDeliveryDate === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(body.expectedDeliveryDate.trim())
                ? body.expectedDeliveryDate.trim()
                : null,
            currency: typeof body.currency === 'string' ? body.currency : 'USD',
            deliveryAddress:
              typeof body.deliveryAddress === 'string' ? body.deliveryAddress.slice(0, 400) : null,
            deliveryNotes:
              typeof body.deliveryNotes === 'string' ? body.deliveryNotes.slice(0, 1000) : null,
            assignedReviewerId,
            priority,
            items,
          },
          editReason: typeof body.editReason === 'string' ? body.editReason.slice(0, 500) : null,
        });
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'approval',
          eventType: 'APPROVAL_PROPOSAL_EDITED',
          entityType: 'approval_request',
          entityId: approvalId,
          outcome: 'success',
          summary: `Edited order proposal ${approvalId.slice(0, 8)} prior to execution.`,
          metadata: { itemCount: items.length },
          correlationId: req.correlationId ?? null,
        });
        res.json(result);
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/approvals/:approvalId/decide',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    mutationRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const decision = body.decision;
      if (decision !== 'Approve' && decision !== 'Reject' && decision !== 'Request Changes') {
        res.status(400).json({
          error: 'INVALID_DECISION',
          message: 'decision must be "Approve", "Reject", or "Request Changes".',
        });
        return;
      }

      try {
        const result = await approvalService.decideApprovalRequest({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userId: ctx.user.id,
          userRole: role,
          decision,
          reason: typeof body.reason === 'string' ? body.reason.slice(0, 1000) : null,
          confirmApproval: body.confirmApproval === true,
        });
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'approval',
          eventType:
            decision === 'Approve'
              ? 'PROPOSAL_APPROVED'
              : decision === 'Reject'
                ? 'PROPOSAL_REJECTED'
                : 'PROPOSAL_CHANGES_REQUESTED',
          entityType: 'approval_request',
          entityId: approvalId,
          outcome: decision === 'Reject' ? 'warning' : 'success',
          summary: `Recorded approval decision "${decision}" for proposal ${approvalId.slice(0, 8)}.`,
          metadata: { decision },
          correlationId: req.correlationId ?? null,
        });
        res.json(result);
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/approvals/:approvalId/comments',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const commentBody = typeof body.body === 'string' ? body.body : '';

      try {
        const comment = await approvalService.addApprovalComment({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userId: ctx.user.id,
          body: commentBody,
        });
        res.status(201).json({ comment });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/approvals/:approvalId/execute',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    mutationRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const confirmExecution = body.confirmExecution === true;

      try {
        const result = await executionEngine.executeApprovedProposal({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userId: ctx.user.id,
          userRole: role,
          confirmExecution,
        });
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'automation',
          eventType: 'AUTOMATION_ORDER_EXECUTED',
          entityType: 'approval_request',
          entityId: approvalId,
          outcome: 'success',
          summary: `Executed approved proposal ${approvalId.slice(0, 8)} into live organization order.`,
          metadata: { idempotentReplay: result.idempotentReplay },
          correlationId: req.correlationId ?? null,
        });
        res.status(result.idempotentReplay ? 200 : 201).json(result);
      } catch (err) {
        const code = err instanceof AutomationExecutionError ? err.code : 'EXECUTION_FAILED';
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'automation',
          eventType: 'AUTOMATION_ORDER_FAILED',
          entityType: 'approval_request',
          entityId: approvalId,
          outcome: 'failure',
          summary: `Post-approval automation execution failed (${code}) for proposal ${approvalId.slice(0, 8)}.`,
          metadata: { errorCode: code },
          correlationId: req.correlationId ?? null,
        });
        sendApprovalError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/approvals/:approvalId/email-draft/send',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;
      const organizationId = getParam(req.params.organizationId);
      const approvalId = getParam(req.params.approvalId);

      if (!isValidUuid(approvalId)) {
        res.status(400).json({ error: 'INVALID_APPROVAL_ID', message: 'Invalid approval ID.' });
        return;
      }

      try {
        await executionEngine.attemptSendEmailDraft({
          supabase: ctx.supabase,
          organizationId,
          approvalId,
          userRole: role,
        });
        res.json({ sent: true });
      } catch (err) {
        sendApprovalError(res, err);
      }
    }
  );

  return router;
}
