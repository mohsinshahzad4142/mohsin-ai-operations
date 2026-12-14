import type { OrgRole } from '../middleware/authMiddleware.ts';
import type { ValidationReport } from '../validation/types.ts';

export type ApprovalStatus = 'Pending Review' | 'Approved' | 'Rejected' | 'Changes Requested';

export type AutomationExecutionState =
  | 'Not Executed'
  | 'Approved Pending Execution'
  | 'Execution In Progress'
  | 'Executed'
  | 'Execution Failed'
  | 'Requires Review';

export type ApprovalPriority = 'Normal' | 'High' | 'Urgent';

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
  role: OrgRole;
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
  sendStatus: 'Draft Only (Provider Not Configured)' | 'Ready For Manual Review' | 'Send Blocked (No Provider)';
}

export interface AutomationActionLogEntry {
  actionKey: string;
  actionName: string;
  status: 'Completed' | 'Failed' | 'Skipped' | 'Blocked';
  summary: string;
  timestamp: string;
  details?: Record<string, unknown>;
}

export interface AutomationActionTemplate {
  action_key: string;
  name: string;
  description: string;
  step_order: number;
  is_enabled: boolean;
  requires_approval: boolean;
}

export interface RevalidationOutcome {
  report: Omit<ValidationReport, 'ai_analysis' | 'ai_analysis_status' | 'ai_model_name'>;
  criticalCount: number;
  warningCount: number;
  estimatedTotal: number;
}
