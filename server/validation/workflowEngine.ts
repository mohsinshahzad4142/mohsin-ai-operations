import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DocumentExtraction } from '../documents/types.ts';
import { isMissingRelationError, isUniqueViolationError } from '../lib/businessValidation.ts';
import {
  defaultValidationSummaryAgent,
  ValidationSummaryAgent,
} from './agents/validationSummaryAgent.ts';
import {
  defaultDeterministicValidationEngine,
  DeterministicValidationEngine,
} from './deterministicValidationEngine.ts';
import type {
  DbCustomerRecord,
  DbProductRecord,
  ValidationReport,
  WorkflowStage,
  WorkflowStageTemplate,
  WorkflowStepStatus,
} from './types.ts';

export const STANDARD_ORDER_VALIDATION_WORKFLOW_KEY = 'standard_order_validation';

export const STANDARD_WORKFLOW_STAGES: WorkflowStageTemplate[] = [
  {
    order: 1,
    stage: 'Received',
    agent: 'WorkflowCoordinator',
    description: 'Registers validation workflow run with idempotency lock and organization scope.',
  },
  {
    order: 2,
    stage: 'Extraction Ready',
    agent: 'OrderAnalysisAgent',
    description: 'Verifies Part 6 extracted proposal completeness and prepares business record context.',
  },
  {
    order: 3,
    stage: 'Validating',
    agent: 'CustomerMatchingAgent · ProductMatchingAgent · QuantityValidationAgent · PriceCurrencyValidationAgent · InventoryValidationAgent',
    description: 'Runs deterministic Layer A rules against live organization customers, catalog SKUs, prices, and stock availability.',
  },
  {
    order: 4,
    stage: 'Validated',
    agent: 'ValidationSummaryAgent',
    description: 'Generates Layer B advisory summary and finalizes Validated / Needs Review / Rejected outcome without modifying business records.',
  },
];

export class ValidationWorkflowError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly executionId?: string;

  constructor(code: string, message: string, httpStatus = 400, executionId?: string) {
    super(message);
    this.name = 'ValidationWorkflowError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.executionId = executionId;
  }
}

export interface WorkflowEngineOptions {
  deterministicEngine?: DeterministicValidationEngine;
  summaryAgent?: ValidationSummaryAgent;
}

export class OrderValidationWorkflowEngine {
  private readonly deterministicEngine: DeterministicValidationEngine;
  private readonly summaryAgent: ValidationSummaryAgent;
  private readonly activeDocumentWorkflows = new Set<string>();

  constructor(options: WorkflowEngineOptions = {}) {
    this.deterministicEngine = options.deterministicEngine ?? defaultDeterministicValidationEngine;
    this.summaryAgent = options.summaryAgent ?? defaultValidationSummaryAgent;
  }

  async ensureDefaultWorkflowDefinition(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId?: string | null;
    allowCreate?: boolean;
  }): Promise<Record<string, unknown> | null> {
    const { data: existing, error } = await params.supabase
      .from('workflow_definitions')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('workflow_key', STANDARD_ORDER_VALIDATION_WORKFLOW_KEY)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        throw new ValidationWorkflowError(
          'MIGRATIONS_PENDING',
          'Validation workflow tables have not been migrated in Supabase yet. Run migration 0008_validation_and_workflows.sql.',
          503
        );
      }
      throw new ValidationWorkflowError('DATABASE_ERROR', error.message, 500);
    }

    if (existing) return existing;
    if (params.allowCreate === false) return null;

    const { data: inserted, error: insertError } = await params.supabase
      .from('workflow_definitions')
      .upsert(
        {
          organization_id: params.organizationId,
          workflow_key: STANDARD_ORDER_VALIDATION_WORKFLOW_KEY,
          name: 'Standard AI Order Validation Pipeline',
          description:
            'Two-layer B2B order validation: deterministic DB checks (customer, SKU, quantity, price/currency, inventory availability) plus Layer B Gemini advisory summary.',
          stages: STANDARD_WORKFLOW_STAGES,
          is_active: true,
          version: 1,
          created_by: params.userId ?? null,
        },
        { onConflict: 'organization_id,workflow_key' }
      )
      .select('*')
      .single();

    if (insertError) {
      return null;
    }

    return inserted ?? null;
  }

  private async logStep(params: {
    supabase: SupabaseClient;
    organizationId: string;
    executionId: string;
    stage: WorkflowStage;
    agentName: string;
    stepStatus: WorkflowStepStatus;
    summary: string;
    details?: Record<string, unknown>;
    durationMs?: number;
  }): Promise<void> {
    const { error } = await params.supabase.from('workflow_step_logs').insert({
      organization_id: params.organizationId,
      workflow_execution_id: params.executionId,
      stage: params.stage,
      agent_name: params.agentName,
      step_status: params.stepStatus,
      summary: params.summary,
      details: params.details ?? {},
      duration_ms: params.durationMs ?? null,
    });

    if (error && !isMissingRelationError(error)) {
      console.warn('[workflow-engine] Failed to record step log:', error.code);
    }
  }

  private async updateExecutionStage(params: {
    supabase: SupabaseClient;
    organizationId: string;
    executionId: string;
    stage: WorkflowStage;
    status: WorkflowStage;
    failureCode?: string | null;
    failureMessage?: string | null;
    completed?: boolean;
  }): Promise<Record<string, unknown> | null> {
    const patch: Record<string, unknown> = {
      current_stage: params.stage,
      status: params.status,
      failure_code: params.failureCode ?? null,
      failure_message: params.failureMessage ?? null,
    };
    if (params.completed) {
      patch.completed_at = new Date().toISOString();
    }

    const { data } = await params.supabase
      .from('workflow_executions')
      .update(patch)
      .eq('id', params.executionId)
      .eq('organization_id', params.organizationId)
      .select('*')
      .maybeSingle();

    return data ?? null;
  }

  async getDocumentValidationBundle(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
  }) {
    const { data: execution, error } = await params.supabase
      .from('workflow_executions')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('document_id', params.documentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        throw new ValidationWorkflowError(
          'MIGRATIONS_PENDING',
          'Validation workflow tables have not been migrated in Supabase yet. Run migration 0008_validation_and_workflows.sql.',
          503
        );
      }
      throw new ValidationWorkflowError('DATABASE_ERROR', error.message, 500);
    }

    if (!execution) {
      return {
        execution: null,
        steps: [],
        report: null,
      };
    }

    const [{ data: steps }, { data: report }] = await Promise.all([
      params.supabase
        .from('workflow_step_logs')
        .select('*')
        .eq('organization_id', params.organizationId)
        .eq('workflow_execution_id', String(execution.id))
        .order('created_at', { ascending: true }),
      params.supabase
        .from('order_validation_reports')
        .select('*')
        .eq('organization_id', params.organizationId)
        .eq('workflow_execution_id', String(execution.id))
        .maybeSingle(),
    ]);

    return {
      execution,
      steps: steps ?? [],
      report: report ?? null,
    };
  }

  async runValidationForDocument(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    documentId: string;
    forceRerun?: boolean;
  }) {
    const activeKey = `${params.organizationId}:${params.documentId}`;
    if (this.activeDocumentWorkflows.has(activeKey)) {
      throw new ValidationWorkflowError(
        'DUPLICATE_WORKFLOW_EXECUTION',
        'A validation workflow is already running for this document.',
        409
      );
    }

    // 1. Load document and latest Part 6 extraction
    const [{ data: doc, error: docError }, { data: extractionRow, error: extError }] =
      await Promise.all([
        params.supabase
          .from('documents')
          .select('*')
          .eq('id', params.documentId)
          .eq('organization_id', params.organizationId)
          .maybeSingle(),
        params.supabase
          .from('document_extractions')
          .select('*')
          .eq('document_id', params.documentId)
          .eq('organization_id', params.organizationId)
          .maybeSingle(),
      ]);

    if (docError || extError) {
      const err = docError ?? extError;
      if (isMissingRelationError(err)) {
        throw new ValidationWorkflowError(
          'MIGRATIONS_PENDING',
          'Document or validation tables have not been migrated yet. Ensure migrations 0007 and 0008 are applied.',
          503
        );
      }
      throw new ValidationWorkflowError('DATABASE_ERROR', err?.message || 'Database error.', 500);
    }

    if (!doc) {
      throw new ValidationWorkflowError('DOCUMENT_NOT_FOUND', 'Document not found.', 404);
    }

    if (
      !extractionRow ||
      (doc.processing_status !== 'Extracted' && doc.processing_status !== 'Needs Review')
    ) {
      throw new ValidationWorkflowError(
        'EXTRACTION_NOT_READY',
        `Document "${doc.original_filename}" is in status "${doc.processing_status}" and has no ready extraction proposal to validate.`,
        422
      );
    }

    const definition = await this.ensureDefaultWorkflowDefinition({
      supabase: params.supabase,
      organizationId: params.organizationId,
      userId: params.userId,
      allowCreate: true,
    });

    const extractionId = String(extractionRow.id);
    const extractionVersion = Number(extractionRow.extraction_version ?? 1);

    // 2. Check existing workflow executions for duplicate/idempotency handling
    const { data: existingExecs, error: execCheckErr } = await params.supabase
      .from('workflow_executions')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('document_id', params.documentId)
      .order('attempt_number', { ascending: false });

    if (execCheckErr) {
      if (isMissingRelationError(execCheckErr)) {
        throw new ValidationWorkflowError(
          'MIGRATIONS_PENDING',
          'Validation workflow tables have not been migrated yet. Run migration 0008_validation_and_workflows.sql.',
          503
        );
      }
      throw new ValidationWorkflowError('DATABASE_ERROR', execCheckErr.message, 500);
    }

    const priorList = existingExecs ?? [];
    const activeExisting = priorList.find(
      (e) =>
        e.status === 'Received' || e.status === 'Extraction Ready' || e.status === 'Validating'
    );
    if (activeExisting) {
      throw new ValidationWorkflowError(
        'DUPLICATE_WORKFLOW_EXECUTION',
        'A validation workflow is already in progress for this document.',
        409,
        String(activeExisting.id)
      );
    }

    const matchingCompleted = priorList.find(
      (e) =>
        String(e.extraction_id) === extractionId &&
        Number(e.extraction_version) === extractionVersion &&
        (e.status === 'Validated' || e.status === 'Needs Review' || e.status === 'Rejected')
    );

    if (matchingCompleted && !params.forceRerun) {
      const bundle = await this.getDocumentValidationBundle({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
      });
      if (bundle.report) {
        return {
          ...bundle,
          idempotentReplay: true,
        };
      }
    }

    const maxAttempt = priorList.reduce(
      (max, item) => Math.max(max, Number(item.attempt_number ?? 1)),
      0
    );
    const nextAttempt = maxAttempt + 1;
    const executionId = randomUUID();
    const idempotencyKey = `${params.documentId}:v${extractionVersion}:attempt-${nextAttempt}`;

    this.activeDocumentWorkflows.add(activeKey);

    try {
      // Stage 1: Received
      const { data: createdExec, error: createExecError } = await params.supabase
        .from('workflow_executions')
        .insert({
          id: executionId,
          organization_id: params.organizationId,
          workflow_definition_id: definition ? String(definition.id) : null,
          document_id: params.documentId,
          extraction_id: extractionId,
          extraction_version: extractionVersion,
          idempotency_key: idempotencyKey,
          current_stage: 'Received',
          status: 'Received',
          attempt_number: nextAttempt,
          triggered_by: params.userId,
        })
        .select('*')
        .single();

      if (createExecError || !createdExec) {
        if (isUniqueViolationError(createExecError)) {
          throw new ValidationWorkflowError(
            'DUPLICATE_WORKFLOW_EXECUTION',
            'A concurrent validation workflow already exists for this document.',
            409
          );
        }
        throw new ValidationWorkflowError(
          'WORKFLOW_CREATE_FAILED',
          createExecError?.message || 'Failed to start workflow execution.',
          500
        );
      }

      await this.logStep({
        supabase: params.supabase,
        organizationId: params.organizationId,
        executionId,
        stage: 'Received',
        agentName: 'WorkflowCoordinator',
        stepStatus: 'Completed',
        summary: `Workflow attempt #${nextAttempt} received for "${doc.original_filename}" (Extraction v${extractionVersion}).`,
        details: { idempotencyKey, sourceType: doc.source_type },
      });

      try {
        // Stage 2: Extraction Ready + Load organization business records
        await this.updateExecutionStage({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Extraction Ready',
          status: 'Extraction Ready',
        });

        const loadStart = Date.now();
        const [customersRes, productsRes] = await Promise.all([
          params.supabase
            .from('customers')
            .select(
              'id, organization_id, customer_code, company_name, contact_name, email, phone, is_archived'
            )
            .eq('organization_id', params.organizationId)
            .limit(1000),
          params.supabase
            .from('products')
            .select(
              'id, organization_id, sku, name, unit, selling_price, purchase_price, currency, stock_quantity, reserved_quantity, minimum_stock_level, is_active'
            )
            .eq('organization_id', params.organizationId)
            .limit(1500),
        ]);

        if (customersRes.error || productsRes.error) {
          throw new ValidationWorkflowError(
            'BUSINESS_CONTEXT_LOAD_FAILED',
            customersRes.error?.message ??
              productsRes.error?.message ??
              'Unable to load organization customers or products for validation.',
            500,
            executionId
          );
        }

        const organizationCustomers = (customersRes.data ?? []) as DbCustomerRecord[];
        const organizationProducts = (productsRes.data ?? []).map((p) => ({
          ...p,
          selling_price: Number(p.selling_price ?? 0),
          purchase_price: Number(p.purchase_price ?? 0),
          stock_quantity: Number(p.stock_quantity ?? 0),
          reserved_quantity: Number(p.reserved_quantity ?? 0),
          minimum_stock_level: Number(p.minimum_stock_level ?? 0),
        })) as DbProductRecord[];

        await this.logStep({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Extraction Ready',
          agentName: 'WorkflowCoordinator',
          stepStatus: 'Completed',
          summary: `Loaded ${organizationCustomers.length} organization customer(s) and ${organizationProducts.length} catalog product(s) for deterministic matching.`,
          durationMs: Math.max(1, Date.now() - loadStart),
          details: {
            customerCount: organizationCustomers.length,
            productCount: organizationProducts.length,
          },
        });

        // Stage 3: Validating (Layer A deterministic agents)
        await this.updateExecutionStage({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Validating',
          status: 'Validating',
        });

        const extractedPayload = extractionRow.extracted_data as DocumentExtraction;
        const deterministicOutcome = this.deterministicEngine.run({
          documentId: params.documentId,
          extractionId,
          extractionVersion,
          extraction: extractedPayload,
          organizationCustomers,
          organizationProducts,
        });

        for (const trace of deterministicOutcome.agentTraces) {
          await this.logStep({
            supabase: params.supabase,
            organizationId: params.organizationId,
            executionId,
            stage: 'Validating',
            agentName: trace.agentName,
            stepStatus: trace.stepStatus,
            summary: trace.summary,
            durationMs: trace.durationMs,
            details: trace.details,
          });
        }

        // Layer B: Gemini advisory explanation & order summary
        const summaryStart = Date.now();
        const aiOutcome = await this.summaryAgent.analyze({
          organizationId: params.organizationId,
          userId: params.userId,
          extraction: extractedPayload,
          deterministicReport: deterministicOutcome.reportWithoutAi,
          supabase: params.supabase,
        });

        await this.logStep({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Validating',
          agentName: this.summaryAgent.agentName,
          stepStatus: aiOutcome.status === 'Completed' ? 'Completed' : 'Warning',
          summary:
            aiOutcome.status === 'Completed'
              ? `Generated advisory validation summary via ${aiOutcome.modelName}.`
              : aiOutcome.warningMessage ?? 'Advisory summary fell back to deterministic template.',
          durationMs: Math.max(1, Date.now() - summaryStart),
          details: {
            aiStatus: aiOutcome.status,
            modelName: aiOutcome.modelName,
          },
        });

        const finalReport: ValidationReport = {
          ...deterministicOutcome.reportWithoutAi,
          ai_analysis: aiOutcome.analysis,
          ai_analysis_status: aiOutcome.status,
          ai_model_name: aiOutcome.modelName,
        };

        // Persist structured validation report
        const { data: savedReport, error: reportError } = await params.supabase
          .from('order_validation_reports')
          .insert({
            organization_id: params.organizationId,
            workflow_execution_id: executionId,
            document_id: params.documentId,
            extraction_id: extractionId,
            extraction_version: extractionVersion,
            overall_status: finalReport.overall_status,
            critical_count: finalReport.issue_counts.critical,
            warning_count: finalReport.issue_counts.warning,
            info_count: finalReport.issue_counts.informational,
            report_data: finalReport,
            ai_summary: aiOutcome.analysis.order_summary,
            ai_model_name: aiOutcome.modelName,
            ai_analysis_status: aiOutcome.status,
            created_by: params.userId,
          })
          .select('*')
          .single();

        if (reportError || !savedReport) {
          throw new ValidationWorkflowError(
            'REPORT_SAVE_FAILED',
            reportError?.message || 'Failed to save validation report.',
            500,
            executionId
          );
        }

        // Terminal workflow stage: Validated | Needs Review | Rejected
        const terminalStage = finalReport.overall_status;
        const completedExec = await this.updateExecutionStage({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: terminalStage,
          status: terminalStage,
          completed: true,
        });

        await this.logStep({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: terminalStage,
          agentName: 'WorkflowCoordinator',
          stepStatus: terminalStage === 'Validated' ? 'Completed' : 'Warning',
          summary: `Workflow finished with deterministic status "${terminalStage}" (${finalReport.issue_counts.critical} critical, ${finalReport.issue_counts.warning} warning, ${finalReport.issue_counts.informational} info).`,
          details: {
            overallStatus: terminalStage,
            issueCounts: finalReport.issue_counts,
          },
        });

        // Non-blocking link to Part 6 extraction_events audit timeline
        await params.supabase.from('extraction_events').insert({
          organization_id: params.organizationId,
          document_id: params.documentId,
          extraction_id: extractionId,
          actor_user_id: params.userId,
          event_type: 'VALIDATION_WORKFLOW_COMPLETED',
          event_details: {
            workflowExecutionId: executionId,
            overallStatus: terminalStage,
            criticalCount: finalReport.issue_counts.critical,
            warningCount: finalReport.issue_counts.warning,
          },
        });

        const { data: steps } = await params.supabase
          .from('workflow_step_logs')
          .select('*')
          .eq('organization_id', params.organizationId)
          .eq('workflow_execution_id', executionId)
          .order('created_at', { ascending: true });

        return {
          execution: completedExec ?? createdExec,
          steps: steps ?? [],
          report: savedReport,
          idempotentReplay: false,
        };
      } catch (innerErr) {
        const failureCode =
          innerErr instanceof ValidationWorkflowError ? innerErr.code : 'WORKFLOW_EXECUTION_FAILED';
        const failureMessage =
          innerErr instanceof Error ? innerErr.message : 'Validation workflow failed unexpectedly.';

        await this.updateExecutionStage({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Failed',
          status: 'Failed',
          failureCode,
          failureMessage,
          completed: true,
        });

        await this.logStep({
          supabase: params.supabase,
          organizationId: params.organizationId,
          executionId,
          stage: 'Failed',
          agentName: 'WorkflowCoordinator',
          stepStatus: 'Failed',
          summary: failureMessage,
          details: { failureCode },
        });

        if (innerErr instanceof ValidationWorkflowError) {
          throw innerErr;
        }
        throw new ValidationWorkflowError(failureCode, failureMessage, 500, executionId);
      }
    } finally {
      this.activeDocumentWorkflows.delete(activeKey);
    }
  }

  async retryWorkflowExecution(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    executionId: string;
  }) {
    const { data: exec, error } = await params.supabase
      .from('workflow_executions')
      .select('*')
      .eq('id', params.executionId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        throw new ValidationWorkflowError(
          'MIGRATIONS_PENDING',
          'Validation workflow tables have not been migrated yet. Run migration 0008_validation_and_workflows.sql.',
          503
        );
      }
      throw new ValidationWorkflowError('DATABASE_ERROR', error.message, 500);
    }

    if (!exec) {
      throw new ValidationWorkflowError(
        'WORKFLOW_EXECUTION_NOT_FOUND',
        'Workflow execution record not found.',
        404
      );
    }

    if (
      exec.status === 'Received' ||
      exec.status === 'Extraction Ready' ||
      exec.status === 'Validating'
    ) {
      throw new ValidationWorkflowError(
        'DUPLICATE_WORKFLOW_EXECUTION',
        'This workflow execution is currently running.',
        409,
        String(exec.id)
      );
    }

    return this.runValidationForDocument({
      supabase: params.supabase,
      organizationId: params.organizationId,
      userId: params.userId,
      documentId: String(exec.document_id),
      forceRerun: true,
    });
  }
}

export const defaultOrderValidationWorkflowEngine = new OrderValidationWorkflowEngine();
