import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateAiUsageSummary, buildOrganizationAnalytics, parseAnalyticsFilters } from '../server/analytics/analyticsService.ts';
import {
  ApprovalServiceError,
  ApprovalWorkflowService,
  buildProposalFromExtraction,
  computeServerEstimatedTotal,
} from '../server/automation/approvalService.ts';
import { buildOrderConfirmationEmailDraft } from '../server/automation/emailConfirmationService.ts';
import {
  AutomationExecutionError,
  ControlledOrderExecutionEngine,
} from '../server/automation/executionEngine.ts';
import type { DocumentExtraction } from '../server/documents/types.ts';
import type { DbProductRecord, ValidationReport } from '../server/validation/types.ts';
import { createMockSupabaseClient } from './helpers/mockSupabase.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const DOC_ID = '44444444-4444-4444-8444-444444444444';
const EXT_ID = '55555555-5555-4555-8555-555555555555';
const APPROVAL_ID = '66666666-6666-4666-8666-666666666666';
const CUST_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '33333333-3333-4333-8333-333333333333';

const BASE_EXTRACTION: DocumentExtraction = {
  document_id: DOC_ID,
  source_type: 'pdf',
  verification_status: 'Unverified Extraction',
  customer_information: {
    company_name: 'Acme Industrial',
    contact_name: 'Jordan Lee',
    email: 'buyer@acme.example',
    phone: null,
    customer_reference: 'ACME-01',
    source_snippet: 'Acme Industrial',
    page_number: 1,
  },
  order_reference: 'PO-901',
  order_date: '2026-12-05',
  requested_delivery_date: '2026-12-15',
  currency: 'USD',
  discount_summary: null,
  tax_summary: null,
  items: [
    {
      product_name: 'Industrial Pump',
      sku: 'PUMP-500',
      quantity: 3,
      unit: 'unit',
      unit_price: 999999, // Untrusted document price; server must use catalog selling_price when computing server total
      discount: null,
      tax: null,
      line_total: null,
      source_text: '3x PUMP-500',
      page_number: 1,
    },
  ],
  delivery_address: '500 Dock St',
  delivery_instructions: 'Call dock manager',
  additional_notes: null,
  field_sources: [],
  missing_fields: [],
  warnings: [],
  extraction_status: 'Extracted',
};

const DB_PRODUCT: DbProductRecord = {
  id: PROD_ID,
  organization_id: ORG_ID,
  sku: 'PUMP-500',
  name: 'Industrial Pump',
  unit: 'unit',
  selling_price: 500,
  purchase_price: 250,
  currency: 'USD',
  stock_quantity: 20,
  reserved_quantity: 2,
  minimum_stock_level: 3,
  is_active: true,
};

test('Approval proposal total uses authoritative catalog price and enforces dual-control + confirmation gates', async () => {
  const proposal = buildProposalFromExtraction({
    extraction: BASE_EXTRACTION,
    validationReport: {
      customer_validation: {
        matched_customer: {
          id: CUST_ID,
          customer_code: 'ACME-01',
          company_name: 'Acme Industrial',
          contact_name: 'Jordan Lee',
          email: 'buyer@acme.example',
          is_archived: false,
          match_reason: 'customer_code',
        },
      },
      product_validation: {
        lines: [
          {
            matched_product: {
              id: PROD_ID,
              sku: 'PUMP-500',
              name: 'Industrial Pump',
              unit: 'unit',
              selling_price: 500,
              currency: 'USD',
              stock_quantity: 20,
              reserved_quantity: 2,
              available_quantity: 18,
              is_active: true,
              match_reason: 'sku',
            },
          },
        ],
      },
    } as unknown as ValidationReport,
  });

  const serverTotal = computeServerEstimatedTotal(proposal, new Map([[PROD_ID, DB_PRODUCT]]));
  assert.equal(serverTotal, 1500);

  const service = new ApprovalWorkflowService();
  const mockSupabase = createMockSupabaseClient({
    tables: {
      organization_approval_policies: [
        {
          organization_id: ORG_ID,
          allow_manager_approval: true,
          allow_member_approval: false,
          require_dual_control_above_amount: 1000,
          reserve_stock_on_execution: true,
          backorder_policy: 'Block',
          updated_by: null,
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      approval_requests: [
        {
          id: APPROVAL_ID,
          organization_id: ORG_ID,
          document_id: DOC_ID,
          extraction_id: EXT_ID,
          extraction_version: 1,
          status: 'Pending Review',
          execution_state: 'Not Executed',
          submitted_by: 'user-submitter',
          approved_order_id: null,
          original_proposal: proposal,
          edited_proposal: null,
        },
      ],
      document_extractions: [
        {
          id: EXT_ID,
          organization_id: ORG_ID,
          document_id: DOC_ID,
          extracted_data: {
            ...BASE_EXTRACTION,
            items: [{ ...BASE_EXTRACTION.items[0], unit_price: 500 }],
          },
        },
      ],
      customers: [
        {
          id: CUST_ID,
          organization_id: ORG_ID,
          customer_code: 'ACME-01',
          company_name: 'Acme Industrial',
          contact_name: 'Jordan Lee',
          email: 'buyer@acme.example',
          phone: null,
          is_archived: false,
        },
      ],
      products: [DB_PRODUCT as unknown as Record<string, unknown>],
    },
  });

  // 1. Missing confirmation checkbox must fail
  await assert.rejects(
    () =>
      service.decideApprovalRequest({
        supabase: mockSupabase,
        organizationId: ORG_ID,
        approvalId: APPROVAL_ID,
        userId: 'user-reviewer',
        userRole: 'Admin',
        decision: 'Approve',
        confirmApproval: false,
      }),
    (err: unknown) => err instanceof ApprovalServiceError && err.code === 'EXPLICIT_CONFIRMATION_REQUIRED'
  );

  // 2. Same user submitting & approving above dual-control threshold ($1,500 > $1,000) must return 403 DUAL_CONTROL_REQUIRED
  await assert.rejects(
    () =>
      service.decideApprovalRequest({
        supabase: mockSupabase,
        organizationId: ORG_ID,
        approvalId: APPROVAL_ID,
        userId: 'user-submitter',
        userRole: 'Owner',
        decision: 'Approve',
        confirmApproval: true,
      }),
    (err: unknown) =>
      err instanceof ApprovalServiceError &&
      err.code === 'DUAL_CONTROL_REQUIRED' &&
      err.httpStatus === 403
  );

  // 3. Short rejection reason must fail
  await assert.rejects(
    () =>
      service.decideApprovalRequest({
        supabase: mockSupabase,
        organizationId: ORG_ID,
        approvalId: APPROVAL_ID,
        userId: 'user-reviewer',
        userRole: 'Manager',
        decision: 'Reject',
        reason: 'no',
      }),
    (err: unknown) => err instanceof ApprovalServiceError && err.code === 'REJECTION_REASON_REQUIRED'
  );
});

test('ControlledOrderExecutionEngine blocks non-approved proposals, enforces dual control, and replays idempotently', async () => {
  const engine = new ControlledOrderExecutionEngine();

  const pendingSupabase = createMockSupabaseClient({
    tables: {
      organization_approval_policies: [],
      approval_requests: [
        {
          id: APPROVAL_ID,
          organization_id: ORG_ID,
          status: 'Pending Review',
          execution_state: 'Not Executed',
        },
      ],
    },
  });

  await assert.rejects(
    () =>
      engine.executeApprovedProposal({
        supabase: pendingSupabase,
        organizationId: ORG_ID,
        approvalId: APPROVAL_ID,
        userId: 'admin-1',
        userRole: 'Admin',
        confirmExecution: true,
      }),
    (err: unknown) => err instanceof AutomationExecutionError && err.code === 'PROPOSAL_NOT_APPROVED'
  );

  const dualControlBlockedSupabase = createMockSupabaseClient({
    tables: {
      organization_approval_policies: [
        {
          organization_id: ORG_ID,
          allow_manager_approval: true,
          allow_member_approval: false,
          require_dual_control_above_amount: 1000,
          reserve_stock_on_execution: true,
          backorder_policy: 'Block',
          updated_by: null,
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      approval_requests: [
        {
          id: APPROVAL_ID,
          organization_id: ORG_ID,
          status: 'Approved',
          estimated_total: 2500,
          currency: 'USD',
          submitted_by: 'same-user',
          latest_decision_by: 'same-user',
        },
      ],
    },
  });

  await assert.rejects(
    () =>
      engine.executeApprovedProposal({
        supabase: dualControlBlockedSupabase,
        organizationId: ORG_ID,
        approvalId: APPROVAL_ID,
        userId: 'other-user',
        userRole: 'Admin',
        confirmExecution: true,
      }),
    (err: unknown) =>
      err instanceof AutomationExecutionError &&
      err.code === 'DUAL_CONTROL_REQUIRED' &&
      err.httpStatus === 403
  );

  const existingRecord = {
    id: 'exec-rec-1',
    organization_id: ORG_ID,
    approval_request_id: APPROVAL_ID,
    order_id: 'ord-99',
    order: { id: 'ord-99', order_number: 'ORD-2026-0099', status: 'Confirmed' },
    email_draft: { subject: 'Order Confirmation ORD-2026-0099' },
  };
  const replaySupabase = createMockSupabaseClient({
    tables: {
      organization_approval_policies: [],
      approval_requests: [
        {
          id: APPROVAL_ID,
          organization_id: ORG_ID,
          status: 'Approved',
          approved_order_id: 'ord-99',
          submitted_by: 'user-a',
          latest_decision_by: 'user-b',
        },
      ],
      order_execution_records: [existingRecord],
      automation_executions: [{ id: 'auto-1', status: 'Completed' }],
    },
  });

  const replayResult = await engine.executeApprovedProposal({
    supabase: replaySupabase,
    organizationId: ORG_ID,
    approvalId: APPROVAL_ID,
    userId: 'user-b',
    userRole: 'Admin',
    confirmExecution: true,
  });

  assert.equal(replayResult.idempotentReplay, true);
  assert.equal((replayResult.order as Record<string, unknown>).order_number, 'ORD-2026-0099');

  const draft = buildOrderConfirmationEmailDraft({
    orderNumber: 'ORD-2026-0099',
    orderStatus: 'Confirmed',
    currency: 'USD',
    totalAmount: 1500,
    customerCompany: 'Acme Industrial',
    customerEmail: 'buyer@acme.example',
    orderReference: 'PO-901',
    expectedDeliveryDate: '2026-12-15',
    sourceFilename: 'po-901.pdf',
    proposal: buildProposalFromExtraction({ extraction: BASE_EXTRACTION }),
  });
  assert.equal(draft.recipientEmail, 'buyer@acme.example');
  assert.equal(draft.providerConfigured, false);
  assert.equal(draft.sendStatus, 'Draft Only (Provider Not Configured)');
});

test('Analytics redacts financial totals for Member role and aggregates AI telemetry accurately', async () => {
  const filters = parseAnalyticsFilters({
    dateFrom: '2026-12-01',
    dateTo: '2026-12-07',
    granularity: 'day',
  });

  const analyticsSupabase = createMockSupabaseClient({
    tables: {
      orders: [
        {
          id: 'ord-1',
          organization_id: ORG_ID,
          customer_id: CUST_ID,
          order_number: 'ORD-1',
          order_date: '2026-12-03',
          status: 'Delivered',
          source: 'PDF',
          total_amount: 2400,
          currency: 'USD',
          created_at: '2026-12-03T10:00:00Z',
          customer: { company_name: 'Acme Industrial', customer_code: 'ACME-01' },
        },
      ],
      order_items: [
        {
          order_id: 'ord-1',
          product_id: PROD_ID,
          product_name_snapshot: 'Industrial Pump',
          sku_snapshot: 'PUMP-500',
          quantity: 4,
          line_total: 2400,
        },
      ],
      products: [DB_PRODUCT as unknown as Record<string, unknown>],
      inventory_transactions: [],
      documents: [],
      email_sources: [],
      workflow_executions: [],
      order_validation_reports: [],
      approval_requests: [],
      automation_executions: [],
      ai_usage_logs: [],
    },
  });

  const memberView = await buildOrganizationAnalytics({
    supabase: analyticsSupabase,
    organizationId: ORG_ID,
    organizationName: 'Acme Workspace',
    role: 'Member',
    filters,
  });

  assert.equal(memberView.permissions.canViewFinancialMetrics, false);
  assert.equal(memberView.orderValueAnalytics.restricted, true);
  assert.equal(memberView.orderValueAnalytics.totalOrderValue, null);
  assert.equal(memberView.orderAnalytics.totalOrders, 1);
  assert.equal(memberView.orderAnalytics.successfullyProcessedOrders, 1);

  const summary = aggregateAiUsageSummary([
    {
      id: '1',
      organizationId: ORG_ID,
      userId: 'u1',
      provider: 'google-gemini',
      modelName: 'gemini-4-hydrogen',
      requestType: 'order_extraction',
      inputTokens: 120,
      outputTokens: 80,
      totalTokens: 200,
      tokenCountSource: 'provider_reported',
      requestStatus: 'success',
      errorCode: null,
      durationMs: 420,
      correlationId: 'c1',
      createdAt: '2026-12-03T10:00:00Z',
    },
    {
      id: '2',
      organizationId: ORG_ID,
      userId: 'u1',
      provider: 'google-gemini',
      modelName: 'gemini-4-hydrogen',
      requestType: 'order_extraction',
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      tokenCountSource: 'unavailable',
      requestStatus: 'error',
      errorCode: 'AI_RATE_LIMITED',
      durationMs: 1200,
      correlationId: 'c2',
      createdAt: '2026-12-03T10:01:00Z',
    },
  ]);

  assert.equal(summary.totalRequests, 2);
  assert.equal(summary.successfulRequests, 1);
  assert.equal(summary.rateLimitedRequests, 1);
  assert.equal(summary.totalTokens, 200);
  assert.equal(summary.unavailableTokenCount, 1);
  assert.equal(summary.avgDurationMs, 810);
});
