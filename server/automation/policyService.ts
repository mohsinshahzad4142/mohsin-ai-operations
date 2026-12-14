import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingRelationError } from '../lib/businessValidation.ts';
import type { OrgRole } from '../middleware/authMiddleware.ts';
import type {
  AutomationActionTemplate,
  BackorderPolicy,
  EffectiveApprovalPermissions,
  OrganizationApprovalPolicy,
} from './types.ts';

export const DEFAULT_AUTOMATION_ACTIONS: AutomationActionTemplate[] = [
  {
    action_key: 'create_approved_order',
    name: 'Create Approved B2B Order',
    description:
      'Atomically creates a verified B2B order and line items using live catalog records and server-calculated totals.',
    step_order: 1,
    is_enabled: true,
    requires_approval: true,
  },
  {
    action_key: 'reserve_inventory',
    name: 'Reserve Stock & Write Inventory Ledger',
    description:
      'Rechecks available stock with row-level locks, prevents negative inventory, and appends Order Reservation ledger entries.',
    step_order: 2,
    is_enabled: true,
    requires_approval: true,
  },
  {
    action_key: 'update_order_status',
    name: 'Update Order Processing Status',
    description:
      'Transitions the created order into Confirmed (when stock is reserved) or Pending and updates proposal execution state.',
    step_order: 3,
    is_enabled: true,
    requires_approval: true,
  },
  {
    action_key: 'generate_confirmation_draft',
    name: 'Generate Order Confirmation Email Draft',
    description:
      'Prepares recipient, subject, and message draft for manual review without automatic outbound sending.',
    step_order: 4,
    is_enabled: true,
    requires_approval: true,
  },
  {
    action_key: 'record_workflow_audit',
    name: 'Record Workflow & Audit Execution Events',
    description:
      'Persists immutable order_execution_records and links completion events into extraction and approval timelines.',
    step_order: 5,
    is_enabled: true,
    requires_approval: true,
  },
];

export function buildDefaultApprovalPolicy(organizationId: string): OrganizationApprovalPolicy {
  return {
    organization_id: organizationId,
    allow_manager_approval: true,
    allow_member_approval: false,
    require_dual_control_above_amount: null,
    reserve_stock_on_execution: true,
    backorder_policy: 'Block',
    updated_by: null,
    updated_at: new Date().toISOString(),
  };
}

export function resolveEffectiveApprovalPermissions(
  role: OrgRole,
  policy: OrganizationApprovalPolicy
): EffectiveApprovalPermissions {
  const canManagePolicy = role === 'Owner' || role === 'Admin';
  const canApproveOrReject =
    role === 'Owner' ||
    role === 'Admin' ||
    (role === 'Manager' && policy.allow_manager_approval) ||
    (role === 'Member' && policy.allow_member_approval);

  const canEditProposals = canApproveOrReject;

  return {
    role,
    canViewApprovals: true,
    canSubmitProposals: true,
    canEditProposals,
    canApproveOrReject,
    canExecuteAutomation: canApproveOrReject,
    canManagePolicy,
  };
}

export async function getOrganizationApprovalPolicy(
  supabase: SupabaseClient,
  organizationId: string
): Promise<OrganizationApprovalPolicy> {
  const { data, error } = await supabase
    .from('organization_approval_policies')
    .select('*')
    .eq('organization_id', organizationId)
    .maybeSingle();

  if (error) {
    if (isMissingRelationError(error)) {
      throw new Error(
        'Part 8 approval tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.'
      );
    }
    throw new Error(error.message);
  }

  if (!data) {
    return buildDefaultApprovalPolicy(organizationId);
  }

  return {
    organization_id: String(data.organization_id),
    allow_manager_approval: Boolean(data.allow_manager_approval),
    allow_member_approval: Boolean(data.allow_member_approval),
    require_dual_control_above_amount:
      data.require_dual_control_above_amount != null
        ? Number(data.require_dual_control_above_amount)
        : null,
    reserve_stock_on_execution: Boolean(data.reserve_stock_on_execution),
    backorder_policy:
      data.backorder_policy === 'Allow Pending Without Reservation'
        ? 'Allow Pending Without Reservation'
        : 'Block',
    updated_by: data.updated_by ? String(data.updated_by) : null,
    updated_at: String(data.updated_at),
  };
}

export async function updateOrganizationApprovalPolicy(params: {
  supabase: SupabaseClient;
  organizationId: string;
  userId: string;
  allowManagerApproval?: boolean;
  allowMemberApproval?: boolean;
  requireDualControlAboveAmount?: number | null;
  reserveStockOnExecution?: boolean;
  backorderPolicy?: BackorderPolicy;
}): Promise<OrganizationApprovalPolicy> {
  const current = await getOrganizationApprovalPolicy(params.supabase, params.organizationId);

  const nextPayload = {
    organization_id: params.organizationId,
    allow_manager_approval:
      params.allowManagerApproval !== undefined
        ? Boolean(params.allowManagerApproval)
        : current.allow_manager_approval,
    allow_member_approval:
      params.allowMemberApproval !== undefined
        ? Boolean(params.allowMemberApproval)
        : current.allow_member_approval,
    require_dual_control_above_amount:
      params.requireDualControlAboveAmount !== undefined
        ? params.requireDualControlAboveAmount
        : current.require_dual_control_above_amount,
    reserve_stock_on_execution:
      params.reserveStockOnExecution !== undefined
        ? Boolean(params.reserveStockOnExecution)
        : current.reserve_stock_on_execution,
    backorder_policy:
      params.backorderPolicy !== undefined ? params.backorderPolicy : current.backorder_policy,
    updated_by: params.userId,
  };

  const { data, error } = await params.supabase
    .from('organization_approval_policies')
    .upsert(nextPayload, { onConflict: 'organization_id' })
    .select('*')
    .single();

  if (error || !data) {
    throw new Error(error?.message || 'Unable to update organization approval policy.');
  }

  return {
    organization_id: String(data.organization_id),
    allow_manager_approval: Boolean(data.allow_manager_approval),
    allow_member_approval: Boolean(data.allow_member_approval),
    require_dual_control_above_amount:
      data.require_dual_control_above_amount != null
        ? Number(data.require_dual_control_above_amount)
        : null,
    reserve_stock_on_execution: Boolean(data.reserve_stock_on_execution),
    backorder_policy:
      data.backorder_policy === 'Allow Pending Without Reservation'
        ? 'Allow Pending Without Reservation'
        : 'Block',
    updated_by: data.updated_by ? String(data.updated_by) : null,
    updated_at: String(data.updated_at),
  };
}

export async function ensureDefaultAutomationActions(params: {
  supabase: SupabaseClient;
  organizationId: string;
  allowCreate: boolean;
}): Promise<Record<string, unknown>[]> {
  const { data: existing, error } = await params.supabase
    .from('automation_actions')
    .select('*')
    .eq('organization_id', params.organizationId)
    .order('step_order', { ascending: true });

  if (error) {
    if (isMissingRelationError(error)) {
      throw new Error(
        'Part 8 automation tables have not been migrated yet. Run migration 0009_approvals_and_automation.sql.'
      );
    }
    throw new Error(error.message);
  }

  if (existing && existing.length > 0) {
    return existing;
  }

  if (!params.allowCreate) {
    return DEFAULT_AUTOMATION_ACTIONS.map((a) => ({
      id: `template-${a.action_key}`,
      organization_id: params.organizationId,
      ...a,
    }));
  }

  const rowsToInsert = DEFAULT_AUTOMATION_ACTIONS.map((a) => ({
    organization_id: params.organizationId,
    ...a,
  }));

  const { data: inserted, error: insertError } = await params.supabase
    .from('automation_actions')
    .upsert(rowsToInsert, { onConflict: 'organization_id,action_key' })
    .select('*')
    .order('step_order', { ascending: true });

  if (insertError || !inserted) {
    return rowsToInsert;
  }

  return inserted;
}
