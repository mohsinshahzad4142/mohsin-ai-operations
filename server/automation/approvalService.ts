import type { SupabaseClient } from '@supabase/supabase-js';
import type { DocumentExtraction } from '../documents/types.ts';
import { isMissingRelationError, sanitizeSearchFilter } from '../lib/businessValidation.ts';
import { isValidUuid, type OrgRole } from '../middleware/authMiddleware.ts';
import {
  defaultDeterministicValidationEngine,
  DeterministicValidationEngine,
} from '../validation/deterministicValidationEngine.ts';
import type { DbCustomerRecord, DbProductRecord, ValidationReport } from '../validation/types.ts';
import {
  getOrganizationApprovalPolicy,
  resolveEffectiveApprovalPermissions,
} from './policyService.ts';
import type {
  ApprovalPriority,
  ApprovalStatus,
  OrderProposalSnapshot,
  ProposalEditHistoryEntry,
  ProposalLineSnapshot,
  RevalidationOutcome,
} from './types.ts';

export class ApprovalServiceError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    code: string,
    message: string,
    httpStatus = 400,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ApprovalServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export function buildProposalFromExtraction(params: {
  extraction: DocumentExtraction;
  validationReport?: ValidationReport | null;
}): OrderProposalSnapshot {
  const { extraction, validationReport } = params;
  const matchedCustomer = validationReport?.customer_validation?.matched_customer ?? null;
  const productLines = validationReport?.product_validation?.lines ?? [];

  const items: ProposalLineSnapshot[] = extraction.items.map((item, idx) => {
    const matchedProd = productLines[idx]?.matched_product ?? null;
    return {
      line_index: idx,
      product_id: matchedProd?.id ?? null,
      sku: matchedProd?.sku ?? item.sku ?? null,
      product_name: matchedProd?.name ?? item.product_name ?? `Line Item ${idx + 1}`,
      quantity:
        typeof item.quantity === 'number' && Number.isFinite(item.quantity) && item.quantity > 0
          ? item.quantity
          : 1,
      unit: matchedProd?.unit ?? item.unit ?? null,
      unit_price:
        typeof item.unit_price === 'number' && Number.isFinite(item.unit_price)
          ? Math.round(item.unit_price * 100) / 100
          : matchedProd?.selling_price ?? null,
      source_text: item.source_text ?? null,
      page_number: item.page_number ?? null,
    };
  });

  return {
    customer_id: matchedCustomer?.id ?? null,
    customer_name:
      matchedCustomer?.company_name ?? extraction.customer_information.company_name ?? null,
    customer_reference:
      matchedCustomer?.customer_code ?? extraction.customer_information.customer_reference ?? null,
    customer_email: matchedCustomer?.email ?? extraction.customer_information.email ?? null,
    order_reference: extraction.order_reference ?? null,
    order_date: extraction.order_date ?? null,
    expected_delivery_date: extraction.requested_delivery_date ?? null,
    currency: (extraction.currency ?? 'USD').trim().toUpperCase().slice(0, 3) || 'USD',
    delivery_address: extraction.delivery_address ?? null,
    delivery_notes: extraction.delivery_instructions ?? extraction.additional_notes ?? null,
    items,
  };
}

export function computeEffectiveProposal(approvalRow: Record<string, unknown>): OrderProposalSnapshot {
  const edited = approvalRow.edited_proposal as OrderProposalSnapshot | null | undefined;
  const original = approvalRow.original_proposal as OrderProposalSnapshot;
  return edited ?? original;
}

export function buildExtractionFromProposal(
  baseExtraction: DocumentExtraction,
  proposal: OrderProposalSnapshot,
  customersById: Map<string, DbCustomerRecord>,
  productsById: Map<string, DbProductRecord>
): DocumentExtraction {
  const selectedCustomer = proposal.customer_id
    ? customersById.get(proposal.customer_id) ?? null
    : null;

  return {
    ...baseExtraction,
    order_reference: proposal.order_reference,
    order_date: proposal.order_date,
    requested_delivery_date: proposal.expected_delivery_date,
    currency: proposal.currency,
    delivery_address: proposal.delivery_address,
    delivery_instructions: proposal.delivery_notes,
    customer_information: {
      ...baseExtraction.customer_information,
      company_name: selectedCustomer?.company_name ?? proposal.customer_name,
      customer_reference: selectedCustomer?.customer_code ?? proposal.customer_reference,
      email: selectedCustomer?.email ?? proposal.customer_email,
    },
    items: proposal.items.map((line) => {
      const dbProd = line.product_id ? productsById.get(line.product_id) ?? null : null;
      const qty = line.quantity;
      const unitPrice = line.unit_price ?? dbProd?.selling_price ?? null;
      return {
        product_name: dbProd?.name ?? line.product_name,
        sku: dbProd?.sku ?? line.sku,
        quantity: qty,
        unit: dbProd?.unit ?? line.unit,
        unit_price: unitPrice,
        discount: null,
        tax: null,
        line_total:
          unitPrice !== null && Number.isFinite(qty)
            ? Math.round(qty * unitPrice * 100) / 100
            : null,
        source_text: line.source_text ?? `Edited line: ${dbProd?.sku ?? line.product_name} x ${qty}`,
        page_number: line.page_number,
      };
    }),
  };
}

export function computeServerEstimatedTotal(
  proposal: OrderProposalSnapshot,
  productsById: Map<string, DbProductRecord>
): number {
  let total = 0;
  for (const item of proposal.items) {
    const dbProd = item.product_id ? productsById.get(item.product_id) ?? null : null;
    const price = dbProd ? Number(dbProd.selling_price) : Number(item.unit_price ?? 0);
    if (Number.isFinite(price) && price >= 0 && Number.isFinite(item.quantity) && item.quantity > 0) {
      total += price * item.quantity;
    }
  }
  return Math.round(total * 100) / 100;
}

export class ApprovalWorkflowService {
  private readonly deterministicEngine: DeterministicValidationEngine;

  constructor(deterministicEngine = defaultDeterministicValidationEngine) {
    this.deterministicEngine = deterministicEngine;
  }

  async loadOrgBusinessRecords(
    supabase: SupabaseClient,
    organizationId: string
  ): Promise<{
    customers: DbCustomerRecord[];
    products: DbProductRecord[];
    customersById: Map<string, DbCustomerRecord>;
    productsById: Map<string, DbProductRecord>;
  }> {
    const [custRes, prodRes] = await Promise.all([
      supabase
        .from('customers')
        .select(
          'id, organization_id, customer_code, company_name, contact_name, email, phone, is_archived'
        )
        .eq('organization_id', organizationId)
        .limit(1000),
      supabase
        .from('products')
        .select(
          'id, organization_id, sku, name, unit, selling_price, purchase_price, currency, stock_quantity, reserved_quantity, minimum_stock_level, is_active'
        )
        .eq('organization_id', organizationId)
        .limit(1500),
    ]);

    if (custRes.error || prodRes.error) {
      throw new ApprovalServiceError(
        'BUSINESS_RECORDS_LOAD_FAILED',
        custRes.error?.message ?? prodRes.error?.message ?? 'Unable to load customers or products.',
        500
      );
    }

    const customers = (custRes.data ?? []) as DbCustomerRecord[];
    const products = (prodRes.data ?? []).map((p) => ({
      ...p,
      selling_price: Number(p.selling_price ?? 0),
      purchase_price: Number(p.purchase_price ?? 0),
      stock_quantity: Number(p.stock_quantity ?? 0),
      reserved_quantity: Number(p.reserved_quantity ?? 0),
      minimum_stock_level: Number(p.minimum_stock_level ?? 0),
    })) as DbProductRecord[];

    return {
      customers,
      products,
      customersById: new Map(customers.map((c) => [c.id, c])),
      productsById: new Map(products.map((p) => [p.id, p])),
    };
  }

  async revalidateProposalAgainstDatabase(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    extractionId: string;
    extractionVersion: number;
    baseExtraction: DocumentExtraction;
    proposal: OrderProposalSnapshot;
  }): Promise<RevalidationOutcome> {
    const { customers, products, customersById, productsById } =
      await this.loadOrgBusinessRecords(params.supabase, params.organizationId);

    const syntheticExtraction = buildExtractionFromProposal(
      params.baseExtraction,
      params.proposal,
      customersById,
      productsById
    );

    const outcome = this.deterministicEngine.run({
      documentId: params.documentId,
      extractionId: params.extractionId,
      extractionVersion: params.extractionVersion,
      extraction: syntheticExtraction,
      organizationCustomers: customers,
      organizationProducts: products,
    });

    // Enforce explicit customerId presence & line productId resolution when reviewer mapped them
    const report = outcome.reportWithoutAi;
    const criticalCount = report.issue_counts.critical;
    const warningCount = report.issue_counts.warning;
    const estimatedTotal = computeServerEstimatedTotal(params.proposal, productsById);

    return {
      report,
      criticalCount,
      warningCount,
      estimatedTotal,
    };
  }

  async submitDocumentForApproval(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    userRole: OrgRole;
    documentId: string;
    priority?: ApprovalPriority;
    assignedReviewerId?: string | null;
    note?: string | null;
  }) {
    const [
      { data: doc, error: docErr },
      { data: extractionRow, error: extErr },
      { data: latestExec },
      { data: latestReport },
    ] = await Promise.all([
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
      params.supabase
        .from('workflow_executions')
        .select('*')
        .eq('document_id', params.documentId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      params.supabase
        .from('order_validation_reports')
        .select('*')
        .eq('document_id', params.documentId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (docErr || extErr) {
      const err = docErr ?? extErr;
      if (isMissingRelationError(err)) {
        throw new ApprovalServiceError(
          'MIGRATIONS_PENDING',
          'Approval or document tables are not migrated yet.',
          503
        );
      }
      throw new ApprovalServiceError('DATABASE_ERROR', err?.message || 'Database error.', 500);
    }

    if (!doc || !extractionRow) {
      throw new ApprovalServiceError(
        'EXTRACTION_NOT_FOUND',
        'Document or extracted order proposal was not found in this organization.',
        404
      );
    }

    if (!latestReport) {
      throw new ApprovalServiceError(
        'VALIDATION_REQUIRED',
        'Run Part 7 AI Order Validation on this document before submitting to the Approval Center.',
        422
      );
    }

    if (params.assignedReviewerId) {
      const { data: reviewerMember } = await params.supabase
        .from('organization_members')
        .select('user_id')
        .eq('organization_id', params.organizationId)
        .eq('user_id', params.assignedReviewerId)
        .maybeSingle();

      if (!reviewerMember) {
        throw new ApprovalServiceError(
          'INVALID_REVIEWER',
          'Assigned reviewer must be a member of this organization.',
          400
        );
      }
    }

    const { data: existingApproval, error: existingErr } = await params.supabase
      .from('approval_requests')
      .select('*')
      .eq('organization_id', params.organizationId)
      .eq('document_id', params.documentId)
      .maybeSingle();

    if (existingErr) {
      if (isMissingRelationError(existingErr)) {
        throw new ApprovalServiceError(
          'MIGRATIONS_PENDING',
          'Part 8 approval tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.',
          503
        );
      }
      throw new ApprovalServiceError('DATABASE_ERROR', existingErr.message, 500);
    }

    const extractedPayload = extractionRow.extracted_data as DocumentExtraction;
    const reportPayload = latestReport.report_data as ValidationReport;
    const extractionVersion = Number(extractionRow.extraction_version ?? 1);

    if (existingApproval) {
      // Idempotent return if already submitted for the same extraction version and not executed
      if (
        Number(existingApproval.extraction_version) === extractionVersion &&
        existingApproval.execution_state !== 'Executed'
      ) {
        return {
          approval: existingApproval,
          alreadySubmitted: true,
        };
      }
      if (existingApproval.execution_state === 'Executed') {
        return {
          approval: existingApproval,
          alreadySubmitted: true,
        };
      }
    }

    const proposal = buildProposalFromExtraction({
      extraction: extractedPayload,
      validationReport: reportPayload,
    });

    const { productsById } = await this.loadOrgBusinessRecords(
      params.supabase,
      params.organizationId
    );
    const estimatedTotal = computeServerEstimatedTotal(proposal, productsById);

    const priority: ApprovalPriority =
      params.priority ??
      (Number(latestReport.critical_count ?? 0) > 0
        ? 'High'
        : estimatedTotal >= 25000
          ? 'High'
          : 'Normal');

    const payload = {
      organization_id: params.organizationId,
      document_id: params.documentId,
      extraction_id: String(extractionRow.id),
      extraction_version: extractionVersion,
      workflow_execution_id: latestExec ? String(latestExec.id) : null,
      validation_report_id: String(latestReport.id),
      status: 'Pending Review' as ApprovalStatus,
      execution_state: 'Not Executed',
      priority,
      assigned_reviewer_id: params.assignedReviewerId ?? null,
      submitted_by: params.userId,
      customer_id: proposal.customer_id,
      customer_name_snapshot: proposal.customer_name,
      order_reference: proposal.order_reference,
      currency: proposal.currency,
      item_count: proposal.items.length,
      estimated_total: estimatedTotal,
      critical_count: Number(latestReport.critical_count ?? 0),
      warning_count: Number(latestReport.warning_count ?? 0),
      source_type: doc.source_type,
      original_proposal: proposal,
      edited_proposal: null,
      has_material_edits: false,
    };

    const { data: savedApproval, error: saveErr } = existingApproval
      ? await params.supabase
          .from('approval_requests')
          .update(payload)
          .eq('id', String(existingApproval.id))
          .eq('organization_id', params.organizationId)
          .select('*')
          .single()
      : await params.supabase
          .from('approval_requests')
          .insert(payload)
          .select('*')
          .single();

    if (saveErr || !savedApproval) {
      throw new ApprovalServiceError(
        'APPROVAL_SUBMIT_FAILED',
        saveErr?.message || 'Unable to submit proposal to approval queue.',
        500
      );
    }

    await params.supabase.from('approval_decisions').insert({
      organization_id: params.organizationId,
      approval_request_id: String(savedApproval.id),
      actor_user_id: params.userId,
      actor_role: params.userRole,
      decision_type: 'Submitted',
      reason: params.note?.trim() || 'Submitted validated order proposal for human review.',
      previous_status: existingApproval ? String(existingApproval.status) : null,
      new_status: 'Pending Review',
      new_snapshot: proposal,
    });

    if (params.note && params.note.trim()) {
      await params.supabase.from('approval_comments').insert({
        organization_id: params.organizationId,
        approval_request_id: String(savedApproval.id),
        author_user_id: params.userId,
        comment_type: 'Review Note',
        body: params.note.trim().slice(0, 2000),
      });
    }

    return {
      approval: savedApproval,
      alreadySubmitted: false,
    };
  }

  async listApprovalRequests(params: {
    supabase: SupabaseClient;
    organizationId: string;
    status?: string;
    customerId?: string;
    assignedReviewerId?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    page: number;
    pageSize: number;
    from: number;
    to: number;
  }) {
    let query = params.supabase
      .from('approval_requests')
      .select(
        '*, document:documents(id, original_filename, source_type, created_at), customer:customers(id, customer_code, company_name)',
        { count: 'exact' }
      )
      .eq('organization_id', params.organizationId);

    if (
      params.status &&
      ['Pending Review', 'Approved', 'Rejected', 'Changes Requested'].includes(params.status)
    ) {
      query = query.eq('status', params.status);
    }

    if (params.customerId && isValidUuid(params.customerId)) {
      query = query.eq('customer_id', params.customerId);
    }

    if (params.assignedReviewerId && isValidUuid(params.assignedReviewerId)) {
      query = query.eq('assigned_reviewer_id', params.assignedReviewerId);
    }

    if (params.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(params.dateFrom)) {
      query = query.gte('created_at', `${params.dateFrom}T00:00:00.000Z`);
    }

    if (params.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo)) {
      query = query.lte('created_at', `${params.dateTo}T23:59:59.999Z`);
    }

    const cleanSearch = sanitizeSearchFilter(params.search);
    if (cleanSearch) {
      query = query.or(
        `order_reference.ilike.%${cleanSearch}%,customer_name_snapshot.ilike.%${cleanSearch}%`
      );
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(params.from, params.to);

    if (error) {
      if (isMissingRelationError(error)) {
        throw new ApprovalServiceError(
          'MIGRATIONS_PENDING',
          'Part 8 approval tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.',
          503
        );
      }
      throw new ApprovalServiceError('APPROVALS_LIST_FAILED', error.message, 500);
    }

    // Aggregate status counters across the organization cleanly
    const { data: statusRows } = await params.supabase
      .from('approval_requests')
      .select('status, execution_state')
      .eq('organization_id', params.organizationId);

    const counts = {
      total: (statusRows ?? []).length,
      pendingReview: 0,
      approved: 0,
      rejected: 0,
      changesRequested: 0,
      executed: 0,
      executionFailed: 0,
    };

    for (const row of statusRows ?? []) {
      if (row.status === 'Pending Review') counts.pendingReview += 1;
      if (row.status === 'Approved') counts.approved += 1;
      if (row.status === 'Rejected') counts.rejected += 1;
      if (row.status === 'Changes Requested') counts.changesRequested += 1;
      if (row.execution_state === 'Executed') counts.executed += 1;
      if (row.execution_state === 'Execution Failed') counts.executionFailed += 1;
    }

    const total = count ?? 0;
    return {
      items: (data ?? []).map((row) => ({
        ...row,
        estimated_total: row.estimated_total != null ? Number(row.estimated_total) : null,
      })),
      counts,
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  }

  async getApprovalDetail(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userRole: OrgRole;
  }) {
    const policy = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);
    const permissions = resolveEffectiveApprovalPermissions(params.userRole, policy);

    const { data: approval, error } = await params.supabase
      .from('approval_requests')
      .select(
        '*, document:documents(id, original_filename, source_type, processing_status, page_count, created_at), customer:customers(id, customer_code, company_name, contact_name, email, phone, billing_address, shipping_address, is_archived)'
      )
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (error) {
      if (isMissingRelationError(error)) {
        throw new ApprovalServiceError(
          'MIGRATIONS_PENDING',
          'Part 8 approval tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.',
          503
        );
      }
      throw new ApprovalServiceError('APPROVAL_DETAIL_FAILED', error.message, 500);
    }

    if (!approval) {
      throw new ApprovalServiceError(
        'APPROVAL_NOT_FOUND',
        'Approval request not found in this organization.',
        404
      );
    }

    const [
      { data: extractionRow },
      { data: validationReport },
      { data: decisions },
      { data: comments },
      { data: automationExecutions },
      { data: orderExecutionRecord },
      { data: emailSource },
    ] = await Promise.all([
      params.supabase
        .from('document_extractions')
        .select('*')
        .eq('id', String(approval.extraction_id))
        .eq('organization_id', params.organizationId)
        .maybeSingle(),
      approval.validation_report_id
        ? params.supabase
            .from('order_validation_reports')
            .select('*')
            .eq('id', String(approval.validation_report_id))
            .eq('organization_id', params.organizationId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      params.supabase
        .from('approval_decisions')
        .select('*, actor:profiles(id, full_name, email)')
        .eq('approval_request_id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: false }),
      params.supabase
        .from('approval_comments')
        .select('*, author:profiles(id, full_name, email)')
        .eq('approval_request_id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: true }),
      params.supabase
        .from('automation_executions')
        .select('*')
        .eq('approval_request_id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: false }),
      params.supabase
        .from('order_execution_records')
        .select('*, order:orders(id, order_number, status, subtotal, tax_amount, discount_amount, total_amount, currency, stock_reserved, created_at)')
        .eq('approval_request_id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .maybeSingle(),
      params.supabase
        .from('email_sources')
        .select('id, subject, sender_email, received_at')
        .eq('document_id', String(approval.document_id))
        .eq('organization_id', params.organizationId)
        .maybeSingle(),
    ]);

    const effectiveProposal = computeEffectiveProposal(approval);
    let liveValidation = null;
    if (extractionRow?.extracted_data) {
      liveValidation = await this.revalidateProposalAgainstDatabase({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: String(approval.document_id),
        extractionId: String(approval.extraction_id),
        extractionVersion: Number(approval.extraction_version ?? 1),
        baseExtraction: extractionRow.extracted_data as DocumentExtraction,
        proposal: effectiveProposal,
      });
    }

    return {
      approval: {
        ...approval,
        estimated_total: approval.estimated_total != null ? Number(approval.estimated_total) : null,
      },
      permissions,
      policy,
      extraction: extractionRow ?? null,
      emailSource: emailSource ?? null,
      validationReport: validationReport ?? null,
      liveValidation,
      decisions: decisions ?? [],
      comments: comments ?? [],
      automationExecutions: automationExecutions ?? [],
      orderExecutionRecord: orderExecutionRecord ?? null,
    };
  }

  async editApprovalProposal(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userId: string;
    userEmail: string | null;
    userRole: OrgRole;
    edits: {
      customerId: string | null;
      orderReference: string | null;
      expectedDeliveryDate: string | null;
      currency: string;
      deliveryAddress: string | null;
      deliveryNotes: string | null;
      assignedReviewerId?: string | null;
      priority?: ApprovalPriority;
      items: Array<{
        productId: string | null;
        productName: string;
        sku: string | null;
        quantity: number;
        unit: string | null;
        unitPrice: number | null;
        sourceText?: string | null;
        pageNumber?: number | null;
      }>;
    };
    editReason?: string | null;
  }) {
    const policy = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);
    const permissions = resolveEffectiveApprovalPermissions(params.userRole, policy);

    if (!permissions.canEditProposals) {
      throw new ApprovalServiceError(
        'FORBIDDEN_EDIT_APPROVAL',
        'Your role does not have permission to edit approval proposals under the current organization policy.',
        403
      );
    }

    const { data: approval, error } = await params.supabase
      .from('approval_requests')
      .select('*')
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (error) {
      throw new ApprovalServiceError('DATABASE_ERROR', error.message, 500);
    }
    if (!approval) {
      throw new ApprovalServiceError('APPROVAL_NOT_FOUND', 'Approval request not found.', 404);
    }
    if (
      approval.execution_state === 'Executed' ||
      approval.execution_state === 'Execution In Progress' ||
      approval.approved_order_id
    ) {
      throw new ApprovalServiceError(
        'APPROVAL_ALREADY_EXECUTED',
        'Cannot edit a proposal after order execution has started or completed.',
        409
      );
    }

    if (!Array.isArray(params.edits.items) || params.edits.items.length === 0) {
      throw new ApprovalServiceError(
        'INVALID_ITEMS',
        'Edited proposal must contain at least one line item.',
        400
      );
    }

    const { customersById, productsById } = await this.loadOrgBusinessRecords(
      params.supabase,
      params.organizationId
    );

    if (params.edits.customerId && !customersById.has(params.edits.customerId)) {
      throw new ApprovalServiceError(
        'CROSS_TENANT_OR_MISSING_CUSTOMER',
        'Selected customer does not belong to this organization.',
        400
      );
    }

    const nextLines: ProposalLineSnapshot[] = params.edits.items.map((item, idx) => {
      if (item.productId && !productsById.has(item.productId)) {
        throw new ApprovalServiceError(
          'CROSS_TENANT_OR_MISSING_PRODUCT',
          `Line ${idx + 1}: selected product does not belong to this organization.`,
          400
        );
      }
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        throw new ApprovalServiceError(
          'INVALID_QUANTITY',
          `Line ${idx + 1}: quantity must be a positive integer.`,
          400
        );
      }
      if (
        item.unitPrice !== null &&
        (!Number.isFinite(item.unitPrice) || item.unitPrice < 0)
      ) {
        throw new ApprovalServiceError(
          'INVALID_UNIT_PRICE',
          `Line ${idx + 1}: unit price cannot be negative.`,
          400
        );
      }

      const dbProd = item.productId ? productsById.get(item.productId) ?? null : null;
      return {
        line_index: idx,
        product_id: item.productId,
        sku: dbProd?.sku ?? item.sku?.trim() ?? null,
        product_name: dbProd?.name ?? item.productName.trim(),
        quantity: item.quantity,
        unit: dbProd?.unit ?? item.unit?.trim() ?? null,
        unit_price:
          item.unitPrice !== null
            ? Math.round(item.unitPrice * 100) / 100
            : dbProd?.selling_price ?? null,
        source_text: item.sourceText ?? null,
        page_number: item.pageNumber ?? null,
      };
    });

    const currency = params.edits.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new ApprovalServiceError(
        'INVALID_CURRENCY',
        'Currency must be a valid 3-letter ISO code (e.g. USD).',
        400
      );
    }

    const dbCustomer = params.edits.customerId
      ? customersById.get(params.edits.customerId) ?? null
      : null;

    const prevProposal = computeEffectiveProposal(approval);
    const nextProposal: OrderProposalSnapshot = {
      customer_id: dbCustomer?.id ?? null,
      customer_name: dbCustomer?.company_name ?? prevProposal.customer_name,
      customer_reference: dbCustomer?.customer_code ?? prevProposal.customer_reference,
      customer_email: dbCustomer?.email ?? prevProposal.customer_email,
      order_reference: params.edits.orderReference?.trim() || null,
      order_date: prevProposal.order_date,
      expected_delivery_date: params.edits.expectedDeliveryDate?.trim() || null,
      currency,
      delivery_address: params.edits.deliveryAddress?.trim() || null,
      delivery_notes: params.edits.deliveryNotes?.trim() || null,
      items: nextLines,
    };

    const fieldChanges: string[] = [];
    if (prevProposal.customer_id !== nextProposal.customer_id) {
      fieldChanges.push(
        `Customer: ${prevProposal.customer_name ?? 'Unassigned'} -> ${nextProposal.customer_name ?? 'Unassigned'}`
      );
    }
    if (prevProposal.order_reference !== nextProposal.order_reference) {
      fieldChanges.push(
        `PO Reference: ${prevProposal.order_reference ?? 'None'} -> ${nextProposal.order_reference ?? 'None'}`
      );
    }
    if (prevProposal.currency !== nextProposal.currency) {
      fieldChanges.push(`Currency: ${prevProposal.currency} -> ${nextProposal.currency}`);
    }
    if (prevProposal.expected_delivery_date !== nextProposal.expected_delivery_date) {
      fieldChanges.push(
        `Delivery Date: ${prevProposal.expected_delivery_date ?? 'None'} -> ${nextProposal.expected_delivery_date ?? 'None'}`
      );
    }
    if (JSON.stringify(prevProposal.items) !== JSON.stringify(nextProposal.items)) {
      fieldChanges.push(`Order Line Items updated (${nextProposal.items.length} line(s))`);
    }

    const materialChange =
      prevProposal.customer_id !== nextProposal.customer_id ||
      prevProposal.currency !== nextProposal.currency ||
      JSON.stringify(prevProposal.items) !== JSON.stringify(nextProposal.items);

    const { data: extractionRow } = await params.supabase
      .from('document_extractions')
      .select('*')
      .eq('id', String(approval.extraction_id))
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    const baseExtraction = extractionRow?.extracted_data as DocumentExtraction | undefined;
    const revalidated = baseExtraction
      ? await this.revalidateProposalAgainstDatabase({
          supabase: params.supabase,
          organizationId: params.organizationId,
          documentId: String(approval.document_id),
          extractionId: String(approval.extraction_id),
          extractionVersion: Number(approval.extraction_version ?? 1),
          baseExtraction,
          proposal: nextProposal,
        })
      : null;

    const prevStatus = String(approval.status) as ApprovalStatus;
    const nextStatus: ApprovalStatus =
      materialChange || prevStatus === 'Changes Requested' ? 'Pending Review' : prevStatus;

    const historyEntry: ProposalEditHistoryEntry = {
      editedBy: params.userId,
      editedByEmail: params.userEmail,
      editedAt: new Date().toISOString(),
      summary:
        params.editReason?.trim() ||
        (fieldChanges.length > 0 ? fieldChanges.join('; ') : 'Reviewer metadata adjustment'),
      materialChange,
      fieldChanges,
    };

    const existingHistory = Array.isArray(approval.edit_history)
      ? (approval.edit_history as ProposalEditHistoryEntry[])
      : [];

    const updatePatch: Record<string, unknown> = {
      customer_id: nextProposal.customer_id,
      customer_name_snapshot: nextProposal.customer_name,
      order_reference: nextProposal.order_reference,
      currency: nextProposal.currency,
      item_count: nextProposal.items.length,
      estimated_total:
        revalidated?.estimatedTotal ?? computeServerEstimatedTotal(nextProposal, productsById),
      critical_count: revalidated?.criticalCount ?? Number(approval.critical_count ?? 0),
      warning_count: revalidated?.warningCount ?? Number(approval.warning_count ?? 0),
      edited_proposal: nextProposal,
      edit_history: [...existingHistory, historyEntry],
      has_material_edits: Boolean(approval.has_material_edits) || materialChange,
      status: nextStatus,
      execution_state: nextStatus === 'Approved' ? 'Approved Pending Execution' : 'Not Executed',
    };

    if (params.edits.assignedReviewerId !== undefined) {
      updatePatch.assigned_reviewer_id = params.edits.assignedReviewerId || null;
    }
    if (params.edits.priority) {
      updatePatch.priority = params.edits.priority;
    }

    const { data: updated, error: updateErr } = await params.supabase
      .from('approval_requests')
      .update(updatePatch)
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .select('*')
      .single();

    if (updateErr || !updated) {
      throw new ApprovalServiceError(
        'APPROVAL_EDIT_FAILED',
        updateErr?.message || 'Unable to save proposal edits.',
        500
      );
    }

    await params.supabase.from('approval_decisions').insert({
      organization_id: params.organizationId,
      approval_request_id: params.approvalId,
      actor_user_id: params.userId,
      actor_role: params.userRole,
      decision_type: 'Edited',
      reason: historyEntry.summary,
      previous_status: prevStatus,
      new_status: nextStatus,
      previous_snapshot: prevProposal,
      new_snapshot: nextProposal,
    });

    if (revalidated) {
      await params.supabase.from('approval_decisions').insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        actor_user_id: params.userId,
        actor_role: params.userRole,
        decision_type: 'Revalidated',
        reason: `Deterministic revalidation after edits: ${revalidated.criticalCount} Critical, ${revalidated.warningCount} Warning.`,
        previous_status: nextStatus,
        new_status: nextStatus,
      });
    }

    return {
      approval: updated,
      revalidation: revalidated,
      reapprovalRequired: prevStatus === 'Approved' && materialChange,
    };
  }

  async decideApprovalRequest(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userId: string;
    userRole: OrgRole;
    decision: 'Approve' | 'Reject' | 'Request Changes';
    reason?: string | null;
    confirmApproval?: boolean;
  }) {
    const policy = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);
    const permissions = resolveEffectiveApprovalPermissions(params.userRole, policy);

    if (!permissions.canApproveOrReject) {
      throw new ApprovalServiceError(
        'FORBIDDEN_APPROVAL_DECISION',
        'Your organization role does not have permission to approve, reject, or request changes on order proposals.',
        403
      );
    }

    const cleanReason = (params.reason ?? '').trim();

    if (params.decision === 'Reject' && cleanReason.length < 3) {
      throw new ApprovalServiceError(
        'REJECTION_REASON_REQUIRED',
        'A descriptive rejection reason (at least 3 characters) is required.',
        400
      );
    }

    if (params.decision === 'Request Changes' && cleanReason.length < 3) {
      throw new ApprovalServiceError(
        'CHANGE_REQUEST_COMMENT_REQUIRED',
        'Review comments describing the requested changes (at least 3 characters) are required.',
        400
      );
    }

    if (params.decision === 'Approve' && params.confirmApproval !== true) {
      throw new ApprovalServiceError(
        'EXPLICIT_CONFIRMATION_REQUIRED',
        'Explicit confirmation is required before approving an order proposal.',
        400
      );
    }

    const { data: approval, error } = await params.supabase
      .from('approval_requests')
      .select('*')
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (error) {
      throw new ApprovalServiceError('DATABASE_ERROR', error.message, 500);
    }
    if (!approval) {
      throw new ApprovalServiceError('APPROVAL_NOT_FOUND', 'Approval request not found.', 404);
    }

    if (approval.execution_state === 'Executed' || approval.approved_order_id) {
      throw new ApprovalServiceError(
        'APPROVAL_ALREADY_EXECUTED',
        'This proposal has already been executed into an order and cannot be modified.',
        409
      );
    }

    if (approval.execution_state === 'Execution In Progress') {
      throw new ApprovalServiceError(
        'EXECUTION_IN_PROGRESS',
        'Automation execution is currently in progress for this proposal.',
        409
      );
    }

    const prevStatus = String(approval.status) as ApprovalStatus;
    const effectiveProposal = computeEffectiveProposal(approval);

    if (params.decision === 'Approve') {
      if (prevStatus === 'Approved') {
        throw new ApprovalServiceError(
          'DUPLICATE_APPROVAL',
          'This proposal is already Approved.',
          409
        );
      }

      const { data: extractionRow } = await params.supabase
        .from('document_extractions')
        .select('*')
        .eq('id', String(approval.extraction_id))
        .eq('organization_id', params.organizationId)
        .maybeSingle();

      if (!extractionRow?.extracted_data) {
        throw new ApprovalServiceError(
          'EXTRACTION_MISSING',
          'Cannot approve because the underlying extraction record is missing.',
          422
        );
      }

      const revalidated = await this.revalidateProposalAgainstDatabase({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: String(approval.document_id),
        extractionId: String(approval.extraction_id),
        extractionVersion: Number(approval.extraction_version ?? 1),
        baseExtraction: extractionRow.extracted_data as DocumentExtraction,
        proposal: effectiveProposal,
      });

      if (!effectiveProposal.customer_id) {
        throw new ApprovalServiceError(
          'CUSTOMER_RESOLUTION_REQUIRED',
          'A verified organization customer must be matched or assigned before approving.',
          422,
          { criticalCount: revalidated.criticalCount }
        );
      }

      const unmappedLine = effectiveProposal.items.find((l) => !l.product_id);
      if (unmappedLine) {
        throw new ApprovalServiceError(
          'PRODUCT_RESOLUTION_REQUIRED',
          `Line "${unmappedLine.product_name}" must be mapped to an active organization catalog SKU before approving.`,
          422
        );
      }

      if (revalidated.criticalCount > 0) {
        const criticalReasons = revalidated.report.issues
          .filter((i) => i.severity === 'Critical')
          .map((i) => i.description)
          .slice(0, 3)
          .join(' ');
        throw new ApprovalServiceError(
          'CRITICAL_VALIDATION_ISSUES',
          `Cannot approve while ${revalidated.criticalCount} Critical issue(s) remain: ${criticalReasons}`,
          422,
          {
            criticalCount: revalidated.criticalCount,
            issues: revalidated.report.issues.filter((i) => i.severity === 'Critical'),
          }
        );
      }

      if (
        policy.require_dual_control_above_amount !== null &&
        revalidated.estimatedTotal > policy.require_dual_control_above_amount &&
        approval.submitted_by &&
        String(approval.submitted_by) === params.userId
      ) {
        throw new ApprovalServiceError(
          'DUAL_CONTROL_REQUIRED',
          `Dual-control policy requires a different reviewer than the submitter for orders exceeding ${effectiveProposal.currency} ${policy.require_dual_control_above_amount.toFixed(2)}.`,
          403,
          {
            threshold: policy.require_dual_control_above_amount,
            estimatedTotal: revalidated.estimatedTotal,
          }
        );
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error: updateErr } = await params.supabase
        .from('approval_requests')
        .update({
          status: 'Approved',
          execution_state: 'Approved Pending Execution',
          critical_count: revalidated.criticalCount,
          warning_count: revalidated.warningCount,
          estimated_total: revalidated.estimatedTotal,
          latest_decision_by: params.userId,
          latest_decision_at: nowIso,
          latest_decision_reason: cleanReason || 'Approved after deterministic validation checks.',
        })
        .eq('id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .select('*')
        .single();

      if (updateErr || !updated) {
        throw new ApprovalServiceError(
          'APPROVAL_UPDATE_FAILED',
          updateErr?.message || 'Unable to record approval decision.',
          500
        );
      }

      await params.supabase.from('approval_decisions').insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        actor_user_id: params.userId,
        actor_role: params.userRole,
        decision_type: 'Approved',
        reason: cleanReason || 'Approved for controlled order execution.',
        previous_status: prevStatus,
        new_status: 'Approved',
        new_snapshot: effectiveProposal,
      });

      await params.supabase.from('approval_comments').insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        author_user_id: params.userId,
        comment_type: 'Approval Confirmation',
        body: cleanReason || 'Proposal approved after deterministic validation checks.',
      });

      return { approval: updated, revalidation: revalidated };
    }

    if (params.decision === 'Reject') {
      const nowIso = new Date().toISOString();
      const { data: updated, error: updateErr } = await params.supabase
        .from('approval_requests')
        .update({
          status: 'Rejected',
          execution_state: 'Not Executed',
          latest_decision_by: params.userId,
          latest_decision_at: nowIso,
          latest_decision_reason: cleanReason,
        })
        .eq('id', params.approvalId)
        .eq('organization_id', params.organizationId)
        .select('*')
        .single();

      if (updateErr || !updated) {
        throw new ApprovalServiceError(
          'REJECTION_UPDATE_FAILED',
          updateErr?.message || 'Unable to record rejection.',
          500
        );
      }

      await params.supabase.from('approval_decisions').insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        actor_user_id: params.userId,
        actor_role: params.userRole,
        decision_type: 'Rejected',
        reason: cleanReason,
        previous_status: prevStatus,
        new_status: 'Rejected',
        previous_snapshot: effectiveProposal,
      });

      await params.supabase.from('approval_comments').insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        author_user_id: params.userId,
        comment_type: 'Rejection Reason',
        body: cleanReason,
      });

      return { approval: updated, revalidation: null };
    }

    // Request Changes
    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await params.supabase
      .from('approval_requests')
      .update({
        status: 'Changes Requested',
        execution_state: 'Requires Review',
        latest_decision_by: params.userId,
        latest_decision_at: nowIso,
        latest_decision_reason: cleanReason,
      })
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .select('*')
      .single();

    if (updateErr || !updated) {
      throw new ApprovalServiceError(
        'CHANGE_REQUEST_FAILED',
        updateErr?.message || 'Unable to record change request.',
        500
      );
    }

    await params.supabase.from('approval_decisions').insert({
      organization_id: params.organizationId,
      approval_request_id: params.approvalId,
      actor_user_id: params.userId,
      actor_role: params.userRole,
      decision_type: 'Changes Requested',
      reason: cleanReason,
      previous_status: prevStatus,
      new_status: 'Changes Requested',
    });

    await params.supabase.from('approval_comments').insert({
      organization_id: params.organizationId,
      approval_request_id: params.approvalId,
      author_user_id: params.userId,
      comment_type: 'Change Request',
      body: cleanReason,
    });

    return { approval: updated, revalidation: null };
  }

  async addApprovalComment(params: {
    supabase: SupabaseClient;
    organizationId: string;
    approvalId: string;
    userId: string;
    body: string;
  }) {
    const clean = params.body.trim();
    if (clean.length < 1 || clean.length > 2000) {
      throw new ApprovalServiceError(
        'INVALID_COMMENT',
        'Comment must be between 1 and 2000 characters.',
        400
      );
    }

    const { data: approval } = await params.supabase
      .from('approval_requests')
      .select('id')
      .eq('id', params.approvalId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (!approval) {
      throw new ApprovalServiceError('APPROVAL_NOT_FOUND', 'Approval request not found.', 404);
    }

    const { data: comment, error } = await params.supabase
      .from('approval_comments')
      .insert({
        organization_id: params.organizationId,
        approval_request_id: params.approvalId,
        author_user_id: params.userId,
        comment_type: 'Review Note',
        body: clean,
      })
      .select('*, author:profiles(id, full_name, email)')
      .single();

    if (error || !comment) {
      throw new ApprovalServiceError('COMMENT_FAILED', error?.message || 'Unable to post comment.', 500);
    }

    return comment;
  }
}

export const defaultApprovalWorkflowService = new ApprovalWorkflowService();
