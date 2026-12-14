import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DocumentExtraction } from '../documents/types.ts';
import { isMissingRelationError, isUniqueViolationError } from '../lib/businessValidation.ts';
import type { OrgRole } from '../middleware/authMiddleware.ts';
import {
  ApprovalWorkflowService,
  computeEffectiveProposal,
  defaultApprovalWorkflowService,
} from './approvalService.ts';
import {
  buildOrderConfirmationEmailDraft,
  isEmailProviderConfigured,
} from './emailConfirmationService.ts';
import {
  ensureDefaultAutomationActions,
  getOrganizationApprovalPolicy,
  resolveEffectiveApprovalPermissions,
} from './policyService.ts';
import type {
  AutomationActionLogEntry,
  OrderProposalSnapshot,
} from './types.ts';

export class AutomationExecutionError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly executionId?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    httpStatus = 400,
    executionId?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AutomationExecutionError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.executionId = executionId;
    this.details = details;
  }
}

export class ControlledOrderExecutionEngine {
  private readonly approvalService: ApprovalWorkflowService;
  private readonly activeApprovalExecutions = new Set<string>();

  constructor(approvalService = defaultApprovalWorkflowService) {
    this.approvalService = approvalService;
  }

  async executeApprovedProposal(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userId: string;
    userRole: OrgRole;
    confirmExecution: boolean;
    triggerType?: 'Manual Approval Execute' | 'Manual Retry';
  }) {
    if (!params.confirmExecution) {
      throw new AutomationExecutionError(
        'EXPLICIT_CONFIRMATION_REQUIRED',
        'Explicit confirmation is required before creating an order and reserving inventory.',
        400
      );
    }

    // 1. Server-side policy & RBAC verification
    const policy = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);
    const permissions = resolveEffectiveApprovalPermissions(params.userRole, policy);

    if (!permissions.canExecuteAutomation) {
      throw new AutomationExecutionError(
        'FORBIDDEN_EXECUTION',
        'Your organization role does not have permission to execute approved orders.',
        403
      );
    }

    const activeLockKey = `${params.organizationId}:${params.approvalId}`;
    if (this.activeApprovalExecutions.has(activeLockKey)) {
      throw new AutomationExecutionError(
        'CONCURRENT_EXECUTION_IN_PROGRESS',
        'Order execution is already in progress for this approval request.',
        409
      );
    }

    // 2. Load canonical approval request & verify organization isolation
    const { data: approval, error: appErr } = await params.supabase
      .from('approval_requests')
      .select('*, document:documents(id, original_filename, source_type)')
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (appErr) {
      if (isMissingRelationError(appErr)) {
        throw new AutomationExecutionError(
          'MIGRATIONS_PENDING',
          'Part 8 approval tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.',
          503
        );
      }
      throw new AutomationExecutionError('DATABASE_ERROR', appErr.message, 500);
    }

    if (!approval) {
      throw new AutomationExecutionError(
        'APPROVAL_NOT_FOUND',
        'Approval request not found in this organization.',
        404
      );
    }

    // 3. Strictly block unapproved or rejected proposals
    if (approval.status !== 'Approved') {
      throw new AutomationExecutionError(
        'PROPOSAL_NOT_APPROVED',
        `Cannot execute proposal in "${approval.status}" status. Only Approved proposals may create orders or reserve stock.`,
        422
      );
    }

    if (
      policy.require_dual_control_above_amount !== null &&
      approval.estimated_total != null &&
      Number(approval.estimated_total) > policy.require_dual_control_above_amount &&
      approval.submitted_by &&
      approval.latest_decision_by &&
      String(approval.submitted_by) === String(approval.latest_decision_by)
    ) {
      throw new AutomationExecutionError(
        'DUAL_CONTROL_REQUIRED',
        `Dual-control policy blocks execution because the same user submitted and approved an order exceeding ${String(approval.currency ?? 'USD')} ${policy.require_dual_control_above_amount.toFixed(2)}.`,
        403
      );
    }

    // 4. Idempotent duplicate-prevention check (already executed?)
    const { data: existingOrderExec } = await params.supabase
      .from('order_execution_records')
      .select('*, order:orders(id, order_number, status, subtotal, tax_amount, discount_amount, total_amount, currency, stock_reserved, created_at)')
      .eq('approval_request_id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (existingOrderExec || approval.approved_order_id) {
      const { data: latestExec } = await params.supabase
        .from('automation_executions')
        .select('*')
        .eq('approval_request_id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      return {
        idempotentReplay: true,
        approval,
        execution: latestExec ?? null,
        orderExecutionRecord: existingOrderExec ?? null,
        order: (existingOrderExec as Record<string, unknown> | null)?.order ?? null,
        emailDraft:
          (existingOrderExec as Record<string, unknown> | null)?.email_draft ?? null,
      };
    }

    // Check active DB lock + previous attempts
    const { data: priorExecutions, error: execListErr } = await params.supabase
      .from('automation_executions')
      .select('*')
      .eq('approval_request_id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .order('attempt_number', { ascending: false });

    if (execListErr) {
      throw new AutomationExecutionError('DATABASE_ERROR', execListErr.message, 500);
    }

    const activeDbRun = (priorExecutions ?? []).find(
      (e) => e.status === 'Queued' || e.status === 'In Progress'
    );
    if (activeDbRun) {
      throw new AutomationExecutionError(
        'CONCURRENT_EXECUTION_IN_PROGRESS',
        'An automation execution is already running for this approval request.',
        409,
        String(activeDbRun.id)
      );
    }

    await ensureDefaultAutomationActions({
      supabase: params.supabase,
      organizationId: params.organizationId,
      allowCreate: true,
    });

    const nextAttempt =
      (priorExecutions ?? []).reduce(
        (max, item) => Math.max(max, Number(item.attempt_number ?? 1)),
        0
      ) + 1;
    const executionId = randomUUID();
    const idempotencyKey = `${params.approvalId}:v${approval.extraction_version}:attempt-${nextAttempt}`;
    const actionLogs: AutomationActionLogEntry[] = [];

    this.activeApprovalExecutions.add(activeLockKey);

    try {
      // Create locked automation execution row
      const { data: createdExec, error: createExecErr } = await params.supabase
        .from('automation_executions')
        .insert({
          id: executionId,
          organization_id: params.organizationId,
          approval_request_id: params.approvalId,
          workflow_execution_id: approval.workflow_execution_id ?? null,
          idempotency_key: idempotencyKey,
          status: 'In Progress',
          trigger_type: params.triggerType ?? 'Manual Approval Execute',
          triggered_by: params.userId,
          attempt_number: nextAttempt,
          action_logs: [],
        })
        .select('*')
        .single();

      if (createExecErr || !createdExec) {
        if (isUniqueViolationError(createExecErr)) {
          throw new AutomationExecutionError(
            'CONCURRENT_EXECUTION_IN_PROGRESS',
            'Another execution attempt is currently active for this approval request.',
            409
          );
        }
        throw new AutomationExecutionError(
          'EXECUTION_START_FAILED',
          createExecErr?.message || 'Unable to start automation execution.',
          500
        );
      }

      await params.supabase
        .from('approval_requests')
        .update({ execution_state: 'Execution In Progress' })
        .eq('id', params.approvalId)
        .eq('organization_id', params.organizationId);

      try {
        // 5–7. Live pre-execution revalidation against database customers, products, prices & inventory
        const effectiveProposal: OrderProposalSnapshot = computeEffectiveProposal(approval);

        const { data: extractionRow } = await params.supabase
          .from('document_extractions')
          .select('*')
          .eq('id', String(approval.extraction_id))
          .eq('organization_id', params.organizationId)
          .maybeSingle();

        if (!extractionRow?.extracted_data) {
          throw new AutomationExecutionError(
            'EXTRACTION_MISSING',
            'Underlying document extraction record is missing.',
            422,
            executionId
          );
        }

        const revalidation = await this.approvalService.revalidateProposalAgainstDatabase({
          supabase: params.supabase,
          organizationId: params.organizationId,
          documentId: String(approval.document_id),
          extractionId: String(approval.extraction_id),
          extractionVersion: Number(approval.extraction_version ?? 1),
          baseExtraction: extractionRow.extracted_data as DocumentExtraction,
          proposal: effectiveProposal,
        });

        const blockingCriticalIssues = revalidation.report.issues.filter((issue) => {
          if (issue.severity !== 'Critical') return false;
          // Respect explicit backorder policy only if stock reservation is disabled and policy allows pending without reservation
          if (
            issue.code === 'INSUFFICIENT_STOCK' &&
            !policy.reserve_stock_on_execution &&
            policy.backorder_policy === 'Allow Pending Without Reservation'
          ) {
            return false;
          }
          return true;
        });

        if (
          !effectiveProposal.customer_id ||
          effectiveProposal.items.some((i) => !i.product_id) ||
          blockingCriticalIssues.length > 0
        ) {
          const reasonSummary =
            !effectiveProposal.customer_id
              ? 'No verified organization customer is assigned.'
              : effectiveProposal.items.some((i) => !i.product_id)
                ? 'One or more line items are not mapped to active organization SKUs.'
                : blockingCriticalIssues
                    .map((i) => i.description)
                    .slice(0, 3)
                    .join(' ');

          actionLogs.push({
            actionKey: 'create_approved_order',
            actionName: 'Pre-Execution Deterministic Safety Gate',
            status: 'Blocked',
            summary: `Execution blocked and proposal returned to review: ${reasonSummary}`,
            timestamp: new Date().toISOString(),
            details: {
              criticalCount: blockingCriticalIssues.length,
            },
          });

          await params.supabase
            .from('automation_executions')
            .update({
              status: 'Blocked',
              failure_code: 'PRE_EXECUTION_VALIDATION_FAILED',
              failure_message: reasonSummary,
              action_logs: actionLogs,
              completed_at: new Date().toISOString(),
            })
            .eq('id', executionId)
            .eq('organization_id', params.organizationId);

          await params.supabase
            .from('approval_requests')
            .update({
              status: 'Changes Requested',
              execution_state: 'Requires Review',
              critical_count: revalidation.criticalCount,
              warning_count: revalidation.warningCount,
            })
            .eq('id', params.approvalId)
            .eq('organization_id', params.organizationId);

          await params.supabase.from('approval_comments').insert({
            organization_id: params.organizationId,
            approval_request_id: params.approvalId,
            author_user_id: params.userId,
            comment_type: 'System Validation',
            body: `Execution blocked during live revalidation: ${reasonSummary}`,
          });

          throw new AutomationExecutionError(
            'PRE_EXECUTION_VALIDATION_FAILED',
            `Execution stopped and proposal returned to review: ${reasonSummary}`,
            422,
            executionId
          );
        }

        // Build authoritative server-side items payload from DB-verified proposal
        const rpcItems = effectiveProposal.items.map((line) => ({
          productId: line.product_id,
          quantity: Math.trunc(line.quantity),
          unitPrice: line.unit_price,
        }));

        const useCatalogPrices = !Boolean(approval.has_material_edits);
        const orderDate =
          effectiveProposal.order_date && /^\d{4}-\d{2}-\d{2}$/.test(effectiveProposal.order_date)
            ? effectiveProposal.order_date
            : new Date().toISOString().slice(0, 10);
        const expectedDeliveryDate =
          effectiveProposal.expected_delivery_date &&
          /^\d{4}-\d{2}-\d{2}$/.test(effectiveProposal.expected_delivery_date)
            ? effectiveProposal.expected_delivery_date >= orderDate
              ? effectiveProposal.expected_delivery_date
              : orderDate
            : null;

        const docObj = approval.document as { original_filename?: string } | null;
        const orderNotes = [
          effectiveProposal.order_reference
            ? `Customer Ref: ${effectiveProposal.order_reference}`
            : null,
          docObj?.original_filename ? `Source: ${docObj.original_filename}` : null,
          effectiveProposal.delivery_address
            ? `Delivery Address: ${effectiveProposal.delivery_address}`
            : null,
          effectiveProposal.delivery_notes ?? null,
        ]
          .filter(Boolean)
          .join(' | ');

        // 8. Execute atomic database transaction (Order + Order Items + Inventory Reservation + Ledger)
        const { data: rpcResult, error: rpcErr } = await params.supabase.rpc(
          'execute_approved_order_atomic',
          {
            p_org_id: params.organizationId,
            p_approval_id: params.approvalId,
            p_customer_id: effectiveProposal.customer_id,
            p_currency: effectiveProposal.currency,
            p_order_date: orderDate,
            p_expected_delivery_date: expectedDeliveryDate,
            p_notes: orderNotes || null,
            p_items: rpcItems,
            p_use_catalog_prices: useCatalogPrices,
          }
        );

        if (rpcErr || !rpcResult) {
          throw new AutomationExecutionError(
            'ATOMIC_EXECUTION_FAILED',
            rpcErr?.message || 'Transactional order creation or stock reservation failed.',
            422,
            executionId
          );
        }

        const typedRpcResult = rpcResult as {
          order: Record<string, unknown>;
          inventory_transaction_ids?: string[];
        };
        const createdOrder = typedRpcResult.order;
        const inventoryTxIds = Array.isArray(typedRpcResult.inventory_transaction_ids)
          ? typedRpcResult.inventory_transaction_ids
          : [];

        actionLogs.push({
          actionKey: 'create_approved_order',
          actionName: 'Create Approved B2B Order',
          status: 'Completed',
          summary: `Created order ${String(createdOrder.order_number)} with server-calculated total ${String(createdOrder.currency)} ${Number(createdOrder.total_amount ?? 0).toFixed(2)}.`,
          timestamp: new Date().toISOString(),
          details: {
            orderId: createdOrder.id,
            orderNumber: createdOrder.order_number,
            totalAmount: Number(createdOrder.total_amount ?? 0),
          },
        });

        actionLogs.push({
          actionKey: 'reserve_inventory',
          actionName: 'Reserve Stock & Write Inventory Ledger',
          status: createdOrder.stock_reserved ? 'Completed' : 'Skipped',
          summary: createdOrder.stock_reserved
            ? `Atomically reserved stock across ${inventoryTxIds.length} catalog product(s) and recorded inventory ledger entries.`
            : 'Stock reservation skipped under explicit organization backorder policy.',
          timestamp: new Date().toISOString(),
          details: {
            inventoryTransactionIds: inventoryTxIds,
          },
        });

        actionLogs.push({
          actionKey: 'update_order_status',
          actionName: 'Update Order Processing Status',
          status: 'Completed',
          summary: `Order status finalized as "${String(createdOrder.status)}".`,
          timestamp: new Date().toISOString(),
          details: { status: createdOrder.status },
        });

        // Fetch verified customer email for draft
        const { data: verifiedCustomer } = await params.supabase
          .from('customers')
          .select('company_name, email')
          .eq('id', effectiveProposal.customer_id)
          .eq('organization_id', params.organizationId)
          .maybeSingle();

        const emailDraft = buildOrderConfirmationEmailDraft({
          orderNumber: String(createdOrder.order_number),
          orderStatus: String(createdOrder.status),
          currency: String(createdOrder.currency),
          totalAmount: Number(createdOrder.total_amount ?? 0),
          customerCompany:
            verifiedCustomer?.company_name ??
            effectiveProposal.customer_name ??
            'Customer',
          customerEmail: verifiedCustomer?.email ?? effectiveProposal.customer_email,
          orderReference: effectiveProposal.order_reference,
          expectedDeliveryDate,
          sourceFilename: docObj?.original_filename ?? null,
          proposal: effectiveProposal,
        });

        actionLogs.push({
          actionKey: 'generate_confirmation_draft',
          actionName: 'Generate Order Confirmation Email Draft',
          status: 'Completed',
          summary: emailDraft.providerConfigured
            ? 'Confirmation draft generated and ready for explicit send action.'
            : 'Confirmation draft generated (sending disabled — no email provider configured).',
          timestamp: new Date().toISOString(),
          details: {
            recipientEmail: emailDraft.recipientEmail,
            providerConfigured: emailDraft.providerConfigured,
          },
        });

        const deliveryStatus = emailDraft.providerConfigured
          ? 'Ready For Manual Review'
          : 'Draft Only (Provider Not Configured)';

        const { data: orderExecRecord, error: recErr } = await params.supabase
          .from('order_execution_records')
          .insert({
            organization_id: params.organizationId,
            approval_request_id: params.approvalId,
            automation_execution_id: executionId,
            order_id: String(createdOrder.id),
            idempotency_key: idempotencyKey,
            source_document_id: String(approval.document_id),
            source_extraction_id: String(approval.extraction_id),
            extracted_snapshot: approval.original_proposal,
            edited_snapshot: approval.edited_proposal ?? null,
            verified_order_snapshot: createdOrder,
            inventory_transaction_ids: inventoryTxIds,
            email_draft: emailDraft,
            email_delivery_status: deliveryStatus,
            executed_by: params.userId,
          })
          .select('*')
          .single();

        if (recErr || !orderExecRecord) {
          throw new AutomationExecutionError(
            'EXECUTION_RECORD_SAVE_FAILED',
            recErr?.message || 'Unable to record immutable order execution history.',
            500,
            executionId
          );
        }

        actionLogs.push({
          actionKey: 'record_workflow_audit',
          actionName: 'Record Workflow & Audit Execution Events',
          status: 'Completed',
          summary: `Recorded immutable order execution link for ${String(createdOrder.order_number)}.`,
          timestamp: new Date().toISOString(),
          details: { orderExecutionRecordId: orderExecRecord.id },
        });

        const { data: completedExec } = await params.supabase
          .from('automation_executions')
          .update({
            status: 'Completed',
            action_logs: actionLogs,
            completed_at: new Date().toISOString(),
          })
          .eq('id', executionId)
          .eq('organization_id', params.organizationId)
          .select('*')
          .single();

        const { data: updatedApproval } = await params.supabase
          .from('approval_requests')
          .update({
            execution_state: 'Executed',
            approved_order_id: String(createdOrder.id),
            estimated_total: Number(createdOrder.total_amount ?? 0),
          })
          .eq('id', params.approvalId)
          .eq('organization_id', params.organizationId)
          .select('*')
          .single();

        // Non-blocking audit link in Part 6 extraction_events
        await params.supabase.from('extraction_events').insert({
          organization_id: params.organizationId,
          document_id: String(approval.document_id),
          extraction_id: String(approval.extraction_id),
          actor_user_id: params.userId,
          event_type: 'APPROVED_ORDER_EXECUTED',
          event_details: {
            approvalRequestId: params.approvalId,
            automationExecutionId: executionId,
            orderId: createdOrder.id,
            orderNumber: createdOrder.order_number,
            inventoryTransactionCount: inventoryTxIds.length,
          },
        });

        return {
          idempotentReplay: false,
          approval: updatedApproval ?? approval,
          execution: completedExec ?? createdExec,
          orderExecutionRecord: orderExecRecord,
          order: createdOrder,
          emailDraft,
        };
      } catch (innerErr) {
        if (
          innerErr instanceof AutomationExecutionError &&
          innerErr.code === 'PRE_EXECUTION_VALIDATION_FAILED'
        ) {
          throw innerErr;
        }

        const failureCode =
          innerErr instanceof AutomationExecutionError
            ? innerErr.code
            : 'AUTOMATION_EXECUTION_FAILED';
        const failureMessage =
          innerErr instanceof Error
            ? innerErr.message
            : 'Order execution failed unexpectedly.';

        actionLogs.push({
          actionKey: 'execution_error',
          actionName: 'Controlled Execution Rollback & Recovery',
          status: 'Failed',
          summary: failureMessage,
          timestamp: new Date().toISOString(),
          details: { failureCode },
        });

        await params.supabase
          .from('automation_executions')
          .update({
            status: 'Failed',
            failure_code: failureCode,
            failure_message: failureMessage,
            action_logs: actionLogs,
            completed_at: new Date().toISOString(),
          })
          .eq('id', executionId)
          .eq('organization_id', params.organizationId);

        await params.supabase
          .from('approval_requests')
          .update({ execution_state: 'Execution Failed' })
          .eq('id', params.approvalId)
          .eq('organization_id', params.organizationId);

        if (innerErr instanceof AutomationExecutionError) {
          throw innerErr;
        }
        throw new AutomationExecutionError(failureCode, failureMessage, 500, executionId);
      }
    } finally {
      this.activeApprovalExecutions.delete(activeLockKey);
    }
  }

  async retryFailedExecution(params: {
    supabase: SupabaseClient;
    organizationId: string;
    executionId: string;
    userId: string;
    userRole: OrgRole;
  }) {
    const { data: exec, error } = await params.supabase
      .from('automation_executions')
      .select('*')
      .eq('id', params.executionId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (error) {
      throw new AutomationExecutionError('DATABASE_ERROR', error.message, 500);
    }
    if (!exec) {
      throw new AutomationExecutionError(
        'AUTOMATION_EXECUTION_NOT_FOUND',
        'Automation execution record not found.',
        404
      );
    }
    if (exec.status === 'Completed') {
      throw new AutomationExecutionError(
        'ALREADY_COMPLETED',
        'Completed automation executions cannot be re-executed to prevent duplicate orders.',
        409
      );
    }
    if (exec.status === 'Queued' || exec.status === 'In Progress') {
      throw new AutomationExecutionError(
        'CONCURRENT_EXECUTION_IN_PROGRESS',
        'This automation execution is currently running.',
        409
      );
    }

    return this.executeApprovedProposal({
      supabase: params.supabase,
      organizationId: params.organizationId,
      approvalId: String(exec.approval_request_id),
      userId: params.userId,
      userRole: params.userRole,
      confirmExecution: true,
      triggerType: 'Manual Retry',
    });
  }

  async attemptSendEmailDraft(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userRole: OrgRole;
  }) {
    const policy = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);
    const permissions = resolveEffectiveApprovalPermissions(params.userRole, policy);
    if (!permissions.canExecuteAutomation) {
      throw new AutomationExecutionError(
        'FORBIDDEN_EMAIL_SEND',
        'Your role does not have permission to send order confirmation emails.',
        403
      );
    }

    const { data: record } = await params.supabase
      .from('order_execution_records')
      .select('id, email_draft')
      .eq('approval_request_id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (!record) {
      throw new AutomationExecutionError(
        'EXECUTION_RECORD_NOT_FOUND',
        'No executed order confirmation draft exists for this approval yet.',
        404
      );
    }

    if (!isEmailProviderConfigured()) {
      throw new AutomationExecutionError(
        'EMAIL_PROVIDER_NOT_CONFIGURED',
        'Email sending is unavailable because no outbound SMTP or email provider is configured on the server.',
        503
      );
    }

    // Even if SMTP vars exist, Part 8 enforces manual review boundary unless explicitly wired to an outbound mailer
    throw new AutomationExecutionError(
      'EMAIL_DELIVERY_MANUAL_ONLY',
      'Outbound email transport is disabled in Part 8 safety mode; copy and send the generated draft from your mail client.',
      503
    );
  }
}

export const defaultControlledOrderExecutionEngine = new ControlledOrderExecutionEngine();
