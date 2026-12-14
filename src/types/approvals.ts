import type { OrganizationRole } from './auth';
import type { DocumentExtractionRecord, DocumentSourceType } from './documents';
import type { OrderValidationReportRecord, ValidationReport } from './validation';

export type ApprovalStatus =
  | 'Pending Review'
  | 'Approved'
  | 'Rejected'
  | 'Changes Requested';

export type AutomationExecutionState =
  | 'Not Executed'
  | 'Approved Pending Execution'
  | 'Execution In Progress'
  | 'Executed'
  | 'Execution Failed'
  | 'Requires Review';

export type ApprovalQueuePriority = 'Normal' | 'High' | 'Urgent';

export type BackorderPolicy = 'Block' | 'Allow Pending Without Reservation';

export interface OrganizationApprovalPolicy {
  organization_id: string;
  allow_manager_approval: boolean;
  allow_member_approval: boolean;
  require_dual_control_above_amount: number | null;
  reserve_stock_on_execution: boolean;
  backorder_policy: BackorderPolicy;
  updated_by: string | null;
  updated_at: string;
}

export interface EffectiveApprovalPermissions {
  role: OrganizationRole;
  canViewApprovals: boolean;
  canSubmitProposals: boolean;
  canEditProposals: boolean;
  canApproveOrReject: boolean;
  canExecuteAutomation: boolean;
  canManagePolicy: boolean;
}

export interface ProposalLineSnapshot {
  line_index: number;
  product_id: string | null;
  sku: string | null;
  product_name: string;
  quantity: number;
  unit: string | null;
  unit_price: number | null;
  source_text: string | null;
  page_number: number | null;
}

export interface OrderProposalSnapshot {
  customer_id: string | null;
  customer_name: string | null;
  customer_reference: string | null;
  customer_email: string | null;
  order_reference: string | null;
  order_date: string | null;
  expected_delivery_date: string | null;
  currency: string;
  delivery_address: string | null;
  delivery_notes: string | null;
  items: ProposalLineSnapshot[];
}

export interface ProposalEditHistoryEntry {
  editedBy: string;
  editedByEmail: string | null;
  editedAt: string;
  summary: string;
  materialChange: boolean;
  fieldChanges: string[];
}

export interface OrderConfirmationEmailDraft {
  recipientEmail: string | null;
  recipientName: string;
  subject: string;
  body: string;
  generatedAt: string;
  providerConfigured: boolean;
  providerStatusMessage: string;
  sendStatus:
    | 'Draft Only (Provider Not Configured)'
    | 'Ready For Manual Review'
    | 'Send Blocked (No Provider)';
}

export interface AutomationActionLogEntry {
  actionKey: string;
  actionName: string;
  status: 'Completed' | 'Failed' | 'Skipped' | 'Blocked';
  summary: string;
  timestamp: string;
  details?: Record<string, unknown>;
}

export interface AutomationActionRecord {
  id: string;
  organization_id: string;
  action_key: string;
  name: string;
  description: string;
  step_order: number;
  is_enabled: boolean;
  requires_approval: boolean;
}

export interface ApprovalRequestRecord {
  id: string;
  organization_id: string;
  document_id: string;
  extraction_id: string;
  extraction_version: number;
  workflow_execution_id: string | null;
  validation_report_id: string | null;
  status: ApprovalStatus;
  execution_state: AutomationExecutionState;
  priority: ApprovalQueuePriority;
  assigned_reviewer_id: string | null;
  submitted_by: string | null;
  customer_id: string | null;
  customer_name_snapshot: string | null;
  order_reference: string | null;
  currency: string;
  item_count: number;
  estimated_total: number | null;
  critical_count: number;
  warning_count: number;
  source_type: DocumentSourceType;
  original_proposal: OrderProposalSnapshot;
  edited_proposal: OrderProposalSnapshot | null;
  edit_history: ProposalEditHistoryEntry[];
  has_material_edits: boolean;
  latest_decision_by: string | null;
  latest_decision_at: string | null;
  latest_decision_reason: string | null;
  approved_order_id: string | null;
  created_at: string;
  updated_at: string;
  document?: {
    id: string;
    original_filename: string;
    source_type: DocumentSourceType;
    processing_status?: string;
    page_count?: number | null;
    created_at: string;
  } | null;
  customer?: {
    id: string;
    customer_code: string;
    company_name: string;
    contact_name?: string | null;
    email?: string | null;
    phone?: string | null;
    billing_address?: string | null;
    shipping_address?: string | null;
    is_archived?: boolean;
  } | null;
}

export interface ApprovalDecisionRecord {
  id: string;
  organization_id: string;
  approval_request_id: string;
  actor_user_id: string;
  actor_role: OrganizationRole;
  decision_type:
    | 'Submitted'
    | 'Approved'
    | 'Rejected'
    | 'Changes Requested'
    | 'Edited'
    | 'Revalidated';
  reason: string | null;
  previous_status: string | null;
  new_status: string;
  created_at: string;
  actor?: {
    id: string;
    full_name: string | null;
    email: string;
  } | null;
}

export interface ApprovalCommentRecord {
  id: string;
  organization_id: string;
  approval_request_id: string;
  author_user_id: string;
  comment_type:
    | 'Review Note'
    | 'Change Request'
    | 'Rejection Reason'
    | 'Approval Confirmation'
    | 'System Validation';
  body: string;
  created_at: string;
  author?: {
    id: string;
    full_name: string | null;
    email: string;
  } | null;
}

export interface AutomationExecutionRecord {
  id: string;
  organization_id: string;
  approval_request_id: string;
  workflow_execution_id: string | null;
  idempotency_key: string;
  status: 'Queued' | 'In Progress' | 'Completed' | 'Failed' | 'Blocked';
  trigger_type: 'Manual Approval Execute' | 'Manual Retry';
  triggered_by: string;
  action_logs: AutomationActionLogEntry[];
  failure_code: string | null;
  failure_message: string | null;
  attempt_number: number;
  started_at: string;
  completed_at: string | null;
  created_at: string;
  approval?: {
    id: string;
    order_reference: string | null;
    customer_name_snapshot: string | null;
    status: ApprovalStatus;
    execution_state: AutomationExecutionState;
    estimated_total: number | null;
    currency: string;
    approved_order_id: string | null;
    document?: {
      original_filename: string;
      source_type: DocumentSourceType;
    } | null;
  } | null;
  order_execution_record?: {
    automation_execution_id: string;
    order_id: string;
    email_delivery_status: string;
    order?: {
      id: string;
      order_number: string;
      status: string;
      total_amount: number;
      currency: string;
    } | null;
  } | null;
}

export interface OrderExecutionRecord {
  id: string;
  organization_id: string;
  approval_request_id: string;
  automation_execution_id: string;
  order_id: string;
  idempotency_key: string;
  source_document_id: string;
  source_extraction_id: string;
  inventory_transaction_ids: string[];
  email_draft: OrderConfirmationEmailDraft;
  email_delivery_status: string;
  executed_by: string;
  executed_at: string;
  order?: {
    id: string;
    order_number: string;
    status: string;
    subtotal: number;
    tax_amount: number;
    discount_amount: number;
    total_amount: number;
    currency: string;
    stock_reserved: boolean;
    created_at: string;
  } | null;
}

export interface ApprovalCountsSummary {
  total: number;
  pendingReview: number;
  approved: number;
  rejected: number;
  changesRequested: number;
  executed: number;
  executionFailed: number;
}

export interface ApprovalsListResponse {
  items: ApprovalRequestRecord[];
  counts: ApprovalCountsSummary;
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  permissions: EffectiveApprovalPermissions;
  policy: OrganizationApprovalPolicy;
}

export interface RevalidationOutcome {
  report: Omit<ValidationReport, 'ai_analysis' | 'ai_analysis_status' | 'ai_model_name'>;
  criticalCount: number;
  warningCount: number;
  estimatedTotal: number;
}

export interface ApprovalDetailResponse {
  approval: ApprovalRequestRecord;
  permissions: EffectiveApprovalPermissions;
  policy: OrganizationApprovalPolicy;
  extraction: DocumentExtractionRecord | null;
  emailSource: {
    id: string;
    subject: string | null;
    sender_email: string | null;
    received_at: string | null;
  } | null;
  validationReport: OrderValidationReportRecord | null;
  liveValidation: RevalidationOutcome | null;
  decisions: ApprovalDecisionRecord[];
  comments: ApprovalCommentRecord[];
  automationExecutions: AutomationExecutionRecord[];
  orderExecutionRecord: OrderExecutionRecord | null;
}

export interface ExecuteApprovalResponse {
  idempotentReplay: boolean;
  approval: ApprovalRequestRecord;
  execution: AutomationExecutionRecord | null;
  orderExecutionRecord: OrderExecutionRecord | null;
  order: Record<string, unknown> | null;
  emailDraft: OrderConfirmationEmailDraft | null;
}

export interface EditApprovalProposalInput {
  customerId: string | null;
  orderReference: string | null;
  expectedDeliveryDate: string | null;
  currency: string;
  deliveryAddress: string | null;
  deliveryNotes: string | null;
  assignedReviewerId?: string | null;
  priority?: ApprovalQueuePriority;
  editReason?: string | null;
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
}
