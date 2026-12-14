import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCopy,
  Edit3,
  History,
  Lock,
  Mail,
  MessageSquare,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator, type SemanticTone } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { approvalsService } from '../services/approvalsService';
import { customerService } from '../services/customerService';
import { productService } from '../services/productService';
import type {
  ApprovalCountsSummary,
  ApprovalDetailResponse,
  ApprovalQueuePriority,
  ApprovalRequestRecord,
  ApprovalStatus,
  AppRouteId,
  AutomationActionRecord,
  AutomationExecutionRecord,
  AutomationExecutionState,
  BackorderPolicy,
  Customer,
  EffectiveApprovalPermissions,
  OrganizationApprovalPolicy,
  Product,
} from '../types';
import { cn, formatDateTime, formatNumber } from '../utilities/formatters';

interface ApprovalsPageProps {
  onNavigate?: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const STATUS_TABS: Array<'All' | ApprovalStatus> = [
  'All',
  'Pending Review',
  'Approved',
  'Changes Requested',
  'Rejected',
];

function getApprovalStatusTone(status: ApprovalStatus): SemanticTone {
  switch (status) {
    case 'Approved':
      return 'success';
    case 'Pending Review':
    case 'Changes Requested':
      return 'warning';
    case 'Rejected':
      return 'danger';
  }
}

function getExecutionStateTone(state: AutomationExecutionState): SemanticTone {
  switch (state) {
    case 'Executed':
      return 'success';
    case 'Approved Pending Execution':
    case 'Execution In Progress':
      return 'info';
    case 'Requires Review':
      return 'warning';
    case 'Execution Failed':
      return 'danger';
    case 'Not Executed':
      return 'neutral';
  }
}

function getRunStatusTone(status: AutomationExecutionRecord['status']): SemanticTone {
  switch (status) {
    case 'Completed':
      return 'success';
    case 'Queued':
    case 'In Progress':
      return 'info';
    case 'Blocked':
      return 'warning';
    case 'Failed':
      return 'danger';
  }
}

function formatMoneyAmount(amount: number | null | undefined, currency = 'USD'): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return `${currency} ${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface EditableProposalLine {
  productId: string | null;
  productName: string;
  sku: string | null;
  quantity: number;
  unit: string | null;
  unitPrice: string;
  sourceText: string | null;
  pageNumber: number | null;
}

export function ApprovalsPage({ onNavigate }: ApprovalsPageProps) {
  const { session, user, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const organizationId = activeOrganization?.id ?? '';
  const accessToken = session?.access_token ?? '';

  const [sectionTab, setSectionTab] = useState<'queue' | 'executions' | 'policy'>('queue');
  const [statusFilter, setStatusFilter] = useState<'All' | ApprovalStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [approvals, setApprovals] = useState<ApprovalRequestRecord[]>([]);
  const [counts, setCounts] = useState<ApprovalCountsSummary>({
    total: 0,
    pendingReview: 0,
    approved: 0,
    rejected: 0,
    changesRequested: 0,
    executed: 0,
    executionFailed: 0,
  });
  const [permissions, setPermissions] = useState<EffectiveApprovalPermissions | null>(null);
  const [policy, setPolicy] = useState<OrganizationApprovalPolicy | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ApprovalDetailResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Catalog lookup data for mapping & proposal editor
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // Proposal editor state
  const [isEditingProposal, setIsEditingProposal] = useState(false);
  const [editCustomerId, setEditCustomerId] = useState('');
  const [editOrderRef, setEditOrderRef] = useState('');
  const [editExpectedDelivery, setEditExpectedDelivery] = useState('');
  const [editCurrency, setEditCurrency] = useState('USD');
  const [editDeliveryAddress, setEditDeliveryAddress] = useState('');
  const [editDeliveryNotes, setEditDeliveryNotes] = useState('');
  const [editPriority, setEditPriority] = useState<ApprovalQueuePriority>('Normal');
  const [editReason, setEditReason] = useState('');
  const [editLines, setEditLines] = useState<EditableProposalLine[]>([]);
  const [isSavingProposal, setIsSavingProposal] = useState(false);

  // Decision & execution controls
  const [decisionMode, setDecisionMode] = useState<'Approve' | 'Reject' | 'Request Changes'>('Approve');
  const [decisionReason, setDecisionReason] = useState('');
  const [confirmApprovalChecked, setConfirmApprovalChecked] = useState(false);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);

  const [confirmExecuteChecked, setConfirmExecuteChecked] = useState(false);
  const [isExecutingOrder, setIsExecutingOrder] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  const [commentBody, setCommentBody] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);

  // Automation Executions & Policy tabs
  const [actionsRegistry, setActionsRegistry] = useState<AutomationActionRecord[]>([]);
  const [executionsList, setExecutionsList] = useState<AutomationExecutionRecord[]>([]);
  const [isLoadingExecutions, setIsLoadingExecutions] = useState(false);
  const [retryingExecId, setRetryingExecId] = useState<string | null>(null);

  const [policyAllowManager, setPolicyAllowManager] = useState(true);
  const [policyAllowMember, setPolicyAllowMember] = useState(false);
  const [policyDualControlInput, setPolicyDualControlInput] = useState('');
  const [policyReserveStock, setPolicyReserveStock] = useState(true);
  const [policyBackorder, setPolicyBackorder] = useState<BackorderPolicy>('Block');
  const [isSavingPolicy, setIsSavingPolicy] = useState(false);

  const syncPolicyForm = useCallback((nextPolicy: OrganizationApprovalPolicy) => {
    setPolicy(nextPolicy);
    setPolicyAllowManager(nextPolicy.allow_manager_approval);
    setPolicyAllowMember(nextPolicy.allow_member_approval);
    setPolicyDualControlInput(
      nextPolicy.require_dual_control_above_amount !== null
        ? String(nextPolicy.require_dual_control_above_amount)
        : ''
    );
    setPolicyReserveStock(nextPolicy.reserve_stock_on_execution);
    setPolicyBackorder(nextPolicy.backorder_policy);
  }, []);

  const hydrateProposalEditor = useCallback((bundle: ApprovalDetailResponse) => {
    const activeProposal = bundle.approval.edited_proposal ?? bundle.approval.original_proposal;
    setEditCustomerId(activeProposal.customer_id ?? '');
    setEditOrderRef(activeProposal.order_reference ?? '');
    setEditExpectedDelivery(activeProposal.expected_delivery_date ?? '');
    setEditCurrency(activeProposal.currency || 'USD');
    setEditDeliveryAddress(activeProposal.delivery_address ?? '');
    setEditDeliveryNotes(activeProposal.delivery_notes ?? '');
    setEditPriority(bundle.approval.priority);
    setEditReason('');
    setEditLines(
      activeProposal.items.map((line) => ({
        productId: line.product_id,
        productName: line.product_name,
        sku: line.sku,
        quantity: line.quantity,
        unit: line.unit,
        unitPrice: line.unit_price !== null ? String(line.unit_price) : '',
        sourceText: line.source_text,
        pageNumber: line.page_number,
      }))
    );
  }, []);

  const fetchApprovals = useCallback(async () => {
    if (!organizationId || !accessToken) {
      setIsLoadingList(false);
      return;
    }

    setIsLoadingList(true);
    setListError(null);
    try {
      const response = await approvalsService.listApprovals({
        organizationId,
        accessToken,
        status: statusFilter,
        search: searchQuery,
        pageSize: 30,
      });
      setApprovals(response.items);
      setCounts(response.counts);
      setPermissions(response.permissions);
      syncPolicyForm(response.policy);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Unable to load approval queue.');
    } finally {
      setIsLoadingList(false);
    }
  }, [organizationId, accessToken, statusFilter, searchQuery, syncPolicyForm]);

  const fetchCatalogReferences = useCallback(async () => {
    if (!organizationId || !accessToken) return;
    try {
      const [custRes, prodRes] = await Promise.all([
        customerService.listCustomers({
          organizationId,
          accessToken,
          archived: 'active',
          pageSize: 100,
        }),
        productService.listProducts({
          organizationId,
          accessToken,
          status: 'active',
          pageSize: 100,
        }),
      ]);
      setCustomers(custRes.items);
      setProducts(prodRes.items);
    } catch {
      // Non-blocking; editor remains usable with current mappings
    }
  }, [organizationId, accessToken]);

  const fetchDetail = useCallback(
    async (approvalId: string) => {
      if (!organizationId || !accessToken) return;
      setSelectedId(approvalId);
      setIsLoadingDetail(true);
      setDetailError(null);
      setConfirmApprovalChecked(false);
      setConfirmExecuteChecked(false);
      setDecisionReason('');
      try {
        const bundle = await approvalsService.getApprovalDetail({
          organizationId,
          accessToken,
          approvalId,
        });
        setDetail(bundle);
        setPermissions(bundle.permissions);
        syncPolicyForm(bundle.policy);
        hydrateProposalEditor(bundle);
      } catch (err) {
        setDetailError(
          err instanceof Error ? err.message : 'Unable to inspect approval proposal.'
        );
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [organizationId, accessToken, syncPolicyForm, hydrateProposalEditor]
  );

  const fetchAutomationTab = useCallback(async () => {
    if (!organizationId || !accessToken) return;
    setIsLoadingExecutions(true);
    try {
      const [actionsRes, execsRes] = await Promise.all([
        approvalsService.listAutomationActions({ organizationId, accessToken }),
        approvalsService.listAutomationExecutions({
          organizationId,
          accessToken,
          pageSize: 25,
        }),
      ]);
      setActionsRegistry(actionsRes.items);
      setExecutionsList(execsRes.items);
    } catch (err) {
      showToast({
        title: 'Unable to load automation logs',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'error',
      });
    } finally {
      setIsLoadingExecutions(false);
    }
  }, [organizationId, accessToken, showToast]);

  useEffect(() => {
    setDetail(null);
    setSelectedId(null);
    setIsEditingProposal(false);
    void fetchApprovals();
    void fetchCatalogReferences();
  }, [organizationId, fetchApprovals, fetchCatalogReferences]);

  useEffect(() => {
    if (sectionTab === 'executions') {
      void fetchAutomationTab();
    }
  }, [sectionTab, fetchAutomationTab]);

  const handleSaveProposalEdits = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail || isSavingProposal) return;

    setIsSavingProposal(true);
    try {
      const res = await approvalsService.editProposal({
        organizationId,
        accessToken,
        approvalId: detail.approval.id,
        input: {
          customerId: editCustomerId || null,
          orderReference: editOrderRef.trim() || null,
          expectedDeliveryDate: editExpectedDelivery || null,
          currency: editCurrency.trim().toUpperCase() || 'USD',
          deliveryAddress: editDeliveryAddress.trim() || null,
          deliveryNotes: editDeliveryNotes.trim() || null,
          priority: editPriority,
          editReason: editReason.trim() || null,
          items: editLines.map((line) => ({
            productId: line.productId || null,
            productName: line.productName.trim() || 'Catalog Line Item',
            sku: line.sku,
            quantity: Math.max(1, Math.trunc(Number(line.quantity) || 1)),
            unit: line.unit,
            unitPrice: line.unitPrice.trim() !== '' ? Number(line.unitPrice) : null,
            sourceText: line.sourceText,
            pageNumber: line.pageNumber,
          })),
        },
      });
      showToast({
        title: res.reapprovalRequired
          ? 'Proposal updated · Re-approval required'
          : 'Proposal updated and revalidated',
        description: res.revalidation
          ? `Live validation: ${res.revalidation.criticalCount} Critical, ${res.revalidation.warningCount} Warning.`
          : 'Changes saved.',
        tone: res.revalidation && res.revalidation.criticalCount > 0 ? 'warning' : 'success',
      });
      setIsEditingProposal(false);
      void fetchApprovals();
      void fetchDetail(detail.approval.id);
    } catch (err) {
      showToast({
        title: 'Unable to save proposal edits',
        description: err instanceof Error ? err.message : 'Validation check failed.',
        tone: 'error',
      });
    } finally {
      setIsSavingProposal(false);
    }
  };

  const handleSubmitDecision = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail || isSubmittingDecision) return;

    setIsSubmittingDecision(true);
    try {
      const res = await approvalsService.decideApproval({
        organizationId,
        accessToken,
        approvalId: detail.approval.id,
        decision: decisionMode,
        reason: decisionReason.trim() || undefined,
        confirmApproval: decisionMode === 'Approve' ? confirmApprovalChecked : false,
      });

      showToast({
        title:
          decisionMode === 'Approve'
            ? 'Proposal approved'
            : decisionMode === 'Reject'
              ? 'Proposal rejected'
              : 'Changes requested',
        description:
          decisionMode === 'Approve'
            ? 'Ready for explicit post-approval order & inventory execution.'
            : `Status updated to ${res.approval.status}.`,
        tone: decisionMode === 'Reject' ? 'warning' : 'success',
      });

      setDecisionReason('');
      setConfirmApprovalChecked(false);
      void fetchApprovals();
      void fetchDetail(detail.approval.id);
    } catch (err) {
      showToast({
        title: `${decisionMode} action blocked`,
        description: err instanceof Error ? err.message : 'Server rejected decision.',
        tone: 'error',
      });
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  const handleExecuteOrder = async () => {
    if (!detail || isExecutingOrder || !confirmExecuteChecked) return;
    setIsExecutingOrder(true);
    try {
      const res = await approvalsService.executeApprovedOrder({
        organizationId,
        accessToken,
        approvalId: detail.approval.id,
        confirmExecution: true,
      });

      const orderNum =
        typeof res.order?.order_number === 'string' ? res.order.order_number : 'Created';
      showToast({
        title: res.idempotentReplay ? `Order ${orderNum} already created` : `Order ${orderNum} created`,
        description: 'Order records and inventory reservations committed transactionally.',
        tone: 'success',
      });
      setConfirmExecuteChecked(false);
      void fetchApprovals();
      void fetchDetail(detail.approval.id);
    } catch (err) {
      showToast({
        title: 'Automation execution stopped',
        description: err instanceof Error ? err.message : 'Order execution failed.',
        tone: 'error',
      });
      void fetchApprovals();
      void fetchDetail(detail.approval.id);
    } finally {
      setIsExecutingOrder(false);
    }
  };

  const handleRetryExecution = async (executionId: string) => {
    if (!organizationId || !accessToken || retryingExecId) return;
    setRetryingExecId(executionId);
    try {
      const res = await approvalsService.retryAutomationExecution({
        organizationId,
        accessToken,
        executionId,
      });
      const orderNum =
        typeof res.order?.order_number === 'string' ? res.order.order_number : 'Order';
      showToast({
        title: 'Execution retry succeeded',
        description: `${orderNum} committed safely.`,
        tone: 'success',
      });
      void fetchApprovals();
      void fetchAutomationTab();
      if (detail) {
        void fetchDetail(detail.approval.id);
      }
    } catch (err) {
      showToast({
        title: 'Retry failed',
        description: err instanceof Error ? err.message : 'Unable to retry execution.',
        tone: 'error',
      });
    } finally {
      setRetryingExecId(null);
    }
  };

  const handlePostComment = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail || !commentBody.trim() || isPostingComment) return;
    setIsPostingComment(true);
    try {
      await approvalsService.addComment({
        organizationId,
        accessToken,
        approvalId: detail.approval.id,
        body: commentBody.trim(),
      });
      setCommentBody('');
      void fetchDetail(detail.approval.id);
    } catch (err) {
      showToast({
        title: 'Comment failed',
        description: err instanceof Error ? err.message : 'Unable to post comment.',
        tone: 'error',
      });
    } finally {
      setIsPostingComment(false);
    }
  };

  const handleAttemptSendEmail = async () => {
    if (!detail || isSendingEmail) return;
    setIsSendingEmail(true);
    try {
      await approvalsService.attemptSendEmailDraft({
        organizationId,
        accessToken,
        approvalId: detail.approval.id,
      });
    } catch (err) {
      showToast({
        title: 'Manual email review required',
        description:
          err instanceof Error
            ? err.message
            : 'Copy the draft below to send from your corporate mail client.',
        tone: 'info',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleCopyEmailDraft = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast({
        title: 'Draft copied',
        description: 'Confirmation email copied to clipboard.',
        tone: 'success',
      });
    } catch {
      showToast({
        title: 'Clipboard unavailable',
        description: 'Select and copy the draft text manually.',
        tone: 'warning',
      });
    }
  };

  const handleSavePolicy = async (event: FormEvent) => {
    event.preventDefault();
    if (!organizationId || !accessToken || isSavingPolicy) return;
    setIsSavingPolicy(true);
    try {
      const dualControlAmount =
        policyDualControlInput.trim() === '' ? null : Number(policyDualControlInput.trim());
      const res = await approvalsService.updatePolicy({
        organizationId,
        accessToken,
        allowManagerApproval: policyAllowManager,
        allowMemberApproval: policyAllowMember,
        requireDualControlAboveAmount: dualControlAmount,
        reserveStockOnExecution: policyReserveStock,
        backorderPolicy: policyBackorder,
      });
      setPermissions(res.permissions);
      syncPolicyForm(res.policy);
      showToast({
        title: 'Approval policy updated',
        description: 'Organization RBAC and execution guardrails saved.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Policy update failed',
        description: err instanceof Error ? err.message : 'Unable to save approval policy.',
        tone: 'error',
      });
    } finally {
      setIsSavingPolicy(false);
    }
  };

  const effectiveProposal = useMemo(() => {
    if (!detail) return null;
    return detail.approval.edited_proposal ?? detail.approval.original_proposal;
  }, [detail]);

  const dualControlAppliesToSelected = useMemo(() => {
    if (!detail || !policy || policy.require_dual_control_above_amount === null) return false;
    const total = detail.liveValidation?.estimatedTotal ?? detail.approval.estimated_total ?? 0;
    return total > policy.require_dual_control_above_amount;
  }, [detail, policy]);

  const isSameSubmitterOnSelected = Boolean(
    detail?.approval.submitted_by && user?.id && detail.approval.submitted_by === user.id
  );

  const queueColumns: Array<DataTableColumn<ApprovalRequestRecord>> = [
    {
      key: 'orderRef',
      header: 'Proposal / Source',
      render: (row) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-medium text-slate-100">
              {row.order_reference ?? 'No PO Ref'}
            </span>
            {row.priority !== 'Normal' && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                {row.priority}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">
            {row.source_type.toUpperCase()} · {row.document?.original_filename ?? 'Document'}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Checks',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-100">
            {row.customer?.company_name ?? row.customer_name_snapshot ?? 'Unassigned Customer'}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
            {row.item_count} line(s) ·{' '}
            <span className={row.critical_count > 0 ? 'text-rose-300' : 'text-emerald-300'}>
              {row.critical_count}C
            </span>{' '}
            /{' '}
            <span className={row.warning_count > 0 ? 'text-amber-300' : 'text-slate-400'}>
              {row.warning_count}W
            </span>
          </p>
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Est. Total',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-medium tabular-nums text-slate-100">
          {formatMoneyAmount(row.estimated_total, row.currency)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Approval',
      render: (row) => (
        <StatusIndicator label={row.status} tone={getApprovalStatusTone(row.status)} />
      ),
    },
    {
      key: 'executionState',
      header: 'Execution',
      render: (row) => (
        <StatusIndicator
          label={row.execution_state}
          tone={getExecutionStateTone(row.execution_state)}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <button
          type="button"
          onClick={() => void fetchDetail(row.id)}
          className={cn(
            'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
            selectedId === row.id
              ? 'border-blue-500 bg-blue-600/20 text-blue-200'
              : 'border-slate-700 bg-[#131C31] text-slate-200 hover:border-blue-500/50 hover:text-white'
          )}
        >
          {selectedId === row.id ? 'Inspecting' : 'Review'}
        </button>
      ),
    },
  ];

  const executionColumns: Array<DataTableColumn<AutomationExecutionRecord>> = [
    {
      key: 'proposal',
      header: 'Approval / Order',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-medium text-slate-100">
            {row.order_execution_record?.order?.order_number ??
              row.approval?.order_reference ??
              row.approval_request_id.slice(0, 8)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {row.approval?.customer_name_snapshot ?? 'Customer'} · Attempt #{row.attempt_number}
          </p>
        </div>
      ),
    },
    {
      key: 'trigger',
      header: 'Trigger',
      render: (row) => <span className="text-xs text-slate-300">{row.trigger_type}</span>,
    },
    {
      key: 'status',
      header: 'Run Status',
      render: (row) => <StatusIndicator label={row.status} tone={getRunStatusTone(row.status)} />,
    },
    {
      key: 'steps',
      header: 'Steps',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs tabular-nums text-slate-300">
          {row.action_logs.length}
        </span>
      ),
    },
    {
      key: 'started',
      header: 'Executed At',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400">{formatDateTime(row.started_at)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSectionTab('queue');
              void fetchDetail(row.approval_request_id);
            }}
            className="rounded-md border border-slate-700 bg-[#131C31] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-blue-500/50"
          >
            Inspect
          </button>
          {permissions?.canExecuteAutomation &&
            (row.status === 'Failed' || row.status === 'Blocked') &&
            !row.approval?.approved_order_id && (
              <button
                type="button"
                disabled={retryingExecId === row.id}
                onClick={() => void handleRetryExecution(row.id)}
                className="rounded-md border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-950/50 disabled:opacity-50"
              >
                {retryingExecId === row.id ? 'Retrying...' : 'Retry'}
              </button>
            )}
        </div>
      ),
    },
  ];

  const canModifySelected = Boolean(
    detail &&
      permissions?.canEditProposals &&
      detail.approval.execution_state !== 'Executed' &&
      detail.approval.execution_state !== 'Execution In Progress' &&
      !detail.approval.approved_order_id
  );

  const canDecideSelected = Boolean(
    detail &&
      permissions?.canApproveOrReject &&
      detail.approval.execution_state !== 'Executed' &&
      detail.approval.execution_state !== 'Execution In Progress' &&
      !detail.approval.approved_order_id
  );

  const canExecuteSelected = Boolean(
    detail &&
      permissions?.canExecuteAutomation &&
      detail.approval.status === 'Approved' &&
      detail.approval.execution_state !== 'Executed' &&
      detail.approval.execution_state !== 'Execution In Progress' &&
      !detail.approval.approved_order_id
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Human Approval & Automation Center"
        description="Review validated order proposals, resolve unmatched customer or SKU lines, enforce organization dual-control policies, and trigger controlled transactional order creation."
        dataContextLabel={`${activeOrganization?.name ?? 'Organization'} · Role: ${
          activeRole ?? 'Member'
        }`}
        actions={
          <button
            type="button"
            onClick={() => {
              void fetchApprovals();
              if (sectionTab === 'executions') void fetchAutomationTab();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0D1424] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-700 hover:text-white"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', isLoadingList && 'animate-spin')}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Pending Review"
          value={formatNumber(counts.pendingReview)}
          detail={`${formatNumber(counts.changesRequested)} awaiting changes`}
          icon={AlertTriangle}
          accent={counts.pendingReview > 0 ? 'amber' : 'neutral'}
          isLoading={isLoadingList}
        />
        <KpiMetricCard
          label="Approved Proposals"
          value={formatNumber(counts.approved)}
          detail="Authorized for order creation"
          icon={CheckCircle2}
          accent="blue"
          isLoading={isLoadingList}
        />
        <KpiMetricCard
          label="Executed Orders"
          value={formatNumber(counts.executed)}
          detail="Committed with stock reservation"
          icon={ShieldCheck}
          accent="emerald"
          isLoading={isLoadingList}
        />
        <KpiMetricCard
          label="Rejected / Failed"
          value={formatNumber(counts.rejected + counts.executionFailed)}
          detail={`${formatNumber(counts.executionFailed)} failed execution(s)`}
          icon={XCircle}
          accent={counts.executionFailed > 0 ? 'amber' : 'neutral'}
          isLoading={isLoadingList}
        />
      </div>

      {/* Section Navigation */}
      <div
        className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0D1424] p-1"
        role="tablist"
        aria-label="Approval center sections"
      >
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'queue'}
          onClick={() => setSectionTab('queue')}
          className={cn(
            'rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
            sectionTab === 'queue'
              ? 'bg-[#17233B] text-blue-300'
              : 'text-slate-400 hover:text-slate-200'
          )}
        >
          Approval Queue ({counts.total})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'executions'}
          onClick={() => setSectionTab('executions')}
          className={cn(
            'rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
            sectionTab === 'executions'
              ? 'bg-[#17233B] text-blue-300'
              : 'text-slate-400 hover:text-slate-200'
          )}
        >
          Automation Executions & Actions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'policy'}
          onClick={() => setSectionTab('policy')}
          className={cn(
            'rounded-md px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
            sectionTab === 'policy'
              ? 'bg-[#17233B] text-blue-300'
              : 'text-slate-400 hover:text-slate-200'
          )}
        >
          Approval Policy & RBAC
        </button>
      </div>

      {listError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-4 text-xs text-rose-200"
        >
          {listError}
        </div>
      )}

      {sectionTab === 'queue' && (
        <div className="space-y-6">
          <SurfaceCard
            title="Approval Queue"
            subtitle="Proposals must pass deterministic checks and human approval before creating orders"
            headerAction={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter PO or customer..."
                    aria-label="Filter approval queue"
                    className="w-48 rounded-lg border border-slate-700 bg-[#0A101E] py-1.5 pr-3 pl-8 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#0A101E] p-1">
                  {STATUS_TABS.map((status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setStatusFilter(status)}
                      className={cn(
                        'rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap',
                        statusFilter === status
                          ? 'bg-[#17233B] text-blue-300'
                          : 'text-slate-400 hover:text-slate-200'
                      )}
                    >
                      {status}
                    </button>
                  ))}
                </div>
              </div>
            }
            noPadding
          >
            <DataTable
              columns={queueColumns}
              rows={approvals}
              rowKey={(row) => row.id}
              isLoading={isLoadingList}
              emptyTitle="No approval proposals in queue"
              emptyDescription="Process a PDF or email order in AI Processing, run Validation, and click Submit for Approval to review it here."
              emptyActionLabel={onNavigate ? 'Open AI Processing' : undefined}
              onEmptyAction={onNavigate ? () => onNavigate('ai-processing') : undefined}
            />
          </SurfaceCard>

          {isLoadingDetail && (
            <SurfaceCard title="Loading Proposal Details...">
              <p className="text-xs text-slate-400">
                Running live database validation against current customers, SKUs, and inventory...
              </p>
            </SurfaceCard>
          )}

          {detailError && !isLoadingDetail && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/35 bg-rose-950/25 p-4 text-xs text-rose-200"
            >
              {detailError}
            </div>
          )}

          {detail && effectiveProposal && !isLoadingDetail && (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
              {/* Left 2 Columns: Proposal Inspection, Editor & Execution */}
              <div className="space-y-6 xl:col-span-2">
                <SurfaceCard
                  title={`Proposal: ${
                    effectiveProposal.order_reference ??
                    detail.approval.document?.original_filename ??
                    detail.approval.id.slice(0, 8)
                  }`}
                  subtitle={`${detail.approval.source_type.toUpperCase()} · Est. Total ${formatMoneyAmount(
                    detail.liveValidation?.estimatedTotal ?? detail.approval.estimated_total,
                    effectiveProposal.currency
                  )} · Submitted ${formatDateTime(detail.approval.created_at)}`}
                  headerAction={
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusIndicator
                        label={detail.approval.status}
                        tone={getApprovalStatusTone(detail.approval.status)}
                      />
                      <StatusIndicator
                        label={detail.approval.execution_state}
                        tone={getExecutionStateTone(detail.approval.execution_state)}
                      />
                      {canModifySelected && (
                        <button
                          type="button"
                          onClick={() => setIsEditingProposal((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/50"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isEditingProposal ? 'Cancel Edit' : 'Edit & Map Records'}</span>
                        </button>
                      )}
                    </div>
                  }
                >
                  <div className="space-y-5">
                    {/* Linked Created Order Banner */}
                    {detail.orderExecutionRecord?.order && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3.5 text-xs">
                        <div>
                          <p className="font-semibold text-emerald-200">
                            Order Executed: {detail.orderExecutionRecord.order.order_number}
                          </p>
                          <p className="mt-0.5 text-emerald-100/80">
                            Status: {detail.orderExecutionRecord.order.status} · Total:{' '}
                            {formatMoneyAmount(
                              detail.orderExecutionRecord.order.total_amount,
                              detail.orderExecutionRecord.order.currency
                            )}{' '}
                            · Stock Reserved:{' '}
                            {detail.orderExecutionRecord.order.stock_reserved ? 'Yes' : 'No'}
                          </p>
                        </div>
                        {onNavigate && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('order-detail', {
                                params: { orderId: detail.orderExecutionRecord!.order!.id },
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <span>View Order</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    )}

                    {/* Live Deterministic Revalidation Summary */}
                    {detail.liveValidation && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                        <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3">
                          <p className="text-slate-400">Live Critical Issues</p>
                          <p
                            className={cn(
                              'mt-1 font-mono text-base font-semibold',
                              detail.liveValidation.criticalCount > 0
                                ? 'text-rose-300'
                                : 'text-emerald-300'
                            )}
                          >
                            {detail.liveValidation.criticalCount}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3">
                          <p className="text-slate-400">Live Warnings</p>
                          <p
                            className={cn(
                              'mt-1 font-mono text-base font-semibold',
                              detail.liveValidation.warningCount > 0
                                ? 'text-amber-300'
                                : 'text-slate-200'
                            )}
                          >
                            {detail.liveValidation.warningCount}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3">
                          <p className="text-slate-400">Catalog Est. Total</p>
                          <p className="mt-1 font-mono text-base font-semibold text-slate-100">
                            {formatMoneyAmount(
                              detail.liveValidation.estimatedTotal,
                              effectiveProposal.currency
                            )}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Proposal Editor vs Read View */}
                    {isEditingProposal ? (
                      <form
                        onSubmit={(e) => void handleSaveProposalEdits(e)}
                        className="space-y-4 rounded-lg border border-blue-500/30 bg-[#0A101E] p-4 text-xs"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label
                              htmlFor="edit-customer"
                              className="block font-medium text-slate-300"
                            >
                              Mapped Customer Account
                            </label>
                            <select
                              id="edit-customer"
                              value={editCustomerId}
                              onChange={(e) => setEditCustomerId(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            >
                              <option value="">— Unassigned —</option>
                              {customers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.company_name} ({c.customer_code})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor="edit-po-ref"
                              className="block font-medium text-slate-300"
                            >
                              PO Reference
                            </label>
                            <input
                              id="edit-po-ref"
                              type="text"
                              value={editOrderRef}
                              onChange={(e) => setEditOrderRef(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="edit-currency"
                              className="block font-medium text-slate-300"
                            >
                              Currency (ISO-3)
                            </label>
                            <input
                              id="edit-currency"
                              type="text"
                              maxLength={3}
                              value={editCurrency}
                              onChange={(e) => setEditCurrency(e.target.value.toUpperCase())}
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="edit-delivery-date"
                              className="block font-medium text-slate-300"
                            >
                              Expected Delivery Date
                            </label>
                            <input
                              id="edit-delivery-date"
                              type="date"
                              value={editExpectedDelivery}
                              onChange={(e) => setEditExpectedDelivery(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="edit-priority"
                              className="block font-medium text-slate-300"
                            >
                              Priority
                            </label>
                            <select
                              id="edit-priority"
                              value={editPriority}
                              onChange={(e) =>
                                setEditPriority(e.target.value as ApprovalQueuePriority)
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            >
                              <option value="Normal">Normal</option>
                              <option value="High">High</option>
                              <option value="Urgent">Urgent</option>
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor="edit-address"
                              className="block font-medium text-slate-300"
                            >
                              Delivery Address
                            </label>
                            <input
                              id="edit-address"
                              type="text"
                              value={editDeliveryAddress}
                              onChange={(e) => setEditDeliveryAddress(e.target.value)}
                              className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-200">
                              Proposal Line Items ({editLines.length})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditLines((prev) => [
                                  ...prev,
                                  {
                                    productId: products[0]?.id ?? null,
                                    productName: products[0]?.name ?? 'Catalog Product',
                                    sku: products[0]?.sku ?? null,
                                    quantity: 1,
                                    unit: products[0]?.unit ?? null,
                                    unitPrice:
                                      products[0] !== undefined
                                        ? String(products[0].selling_price)
                                        : '',
                                    sourceText: 'Added during human approval review',
                                    pageNumber: null,
                                  },
                                ])
                              }
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#131C31] px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50"
                            >
                              <Plus className="h-3 w-3" aria-hidden="true" />
                              <span>Add Line</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {editLines.map((line, idx) => (
                              <div
                                key={idx}
                                className="grid grid-cols-1 gap-2 rounded-lg border border-slate-800 bg-[#070B14] p-2.5 sm:grid-cols-12 sm:items-center"
                              >
                                <div className="sm:col-span-6">
                                  <select
                                    aria-label={`Catalog SKU for line ${idx + 1}`}
                                    value={line.productId ?? ''}
                                    onChange={(e) => {
                                      const pid = e.target.value || null;
                                      const prod = products.find((p) => p.id === pid);
                                      setEditLines((prev) =>
                                        prev.map((item, i) =>
                                          i === idx
                                            ? {
                                                ...item,
                                                productId: pid,
                                                productName: prod?.name ?? item.productName,
                                                sku: prod?.sku ?? item.sku,
                                                unit: prod?.unit ?? item.unit,
                                                unitPrice:
                                                  prod !== undefined
                                                    ? String(prod.selling_price)
                                                    : item.unitPrice,
                                              }
                                            : item
                                        )
                                      );
                                    }}
                                    className="h-8 w-full rounded border border-slate-700 bg-[#0A101E] px-2 text-xs text-slate-100"
                                  >
                                    <option value="">
                                      — Unmapped: {line.productName} ({line.sku ?? 'No SKU'}) —
                                    </option>
                                    {products.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.sku} · {p.name} ({p.currency} {Number(p.selling_price).toFixed(2)})
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="sm:col-span-2">
                                  <input
                                    type="number"
                                    min={1}
                                    step={1}
                                    aria-label={`Quantity for line ${idx + 1}`}
                                    value={line.quantity}
                                    onChange={(e) =>
                                      setEditLines((prev) =>
                                        prev.map((item, i) =>
                                          i === idx
                                            ? { ...item, quantity: Math.max(1, Number(e.target.value) || 1) }
                                            : item
                                        )
                                      )
                                    }
                                    className="h-8 w-full rounded border border-slate-700 bg-[#0A101E] px-2 text-right font-mono text-xs text-slate-100"
                                  />
                                </div>
                                <div className="sm:col-span-3">
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    aria-label={`Unit price for line ${idx + 1}`}
                                    value={line.unitPrice}
                                    onChange={(e) =>
                                      setEditLines((prev) =>
                                        prev.map((item, i) =>
                                          i === idx ? { ...item, unitPrice: e.target.value } : item
                                        )
                                      )
                                    }
                                    placeholder="Unit price"
                                    className="h-8 w-full rounded border border-slate-700 bg-[#0A101E] px-2 text-right font-mono text-xs text-slate-100"
                                  />
                                </div>
                                <div className="flex justify-end sm:col-span-1">
                                  <button
                                    type="button"
                                    disabled={editLines.length <= 1}
                                    onClick={() =>
                                      setEditLines((prev) => prev.filter((_, i) => i !== idx))
                                    }
                                    aria-label={`Remove line ${idx + 1}`}
                                    className="rounded p-1 text-slate-400 hover:bg-rose-950/40 hover:text-rose-300 disabled:opacity-40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div>
                          <label htmlFor="edit-reason" className="block font-medium text-slate-300">
                            Edit Audit Note (Optional)
                          </label>
                          <input
                            id="edit-reason"
                            type="text"
                            value={editReason}
                            onChange={(e) => setEditReason(e.target.value)}
                            placeholder="e.g., Mapped extracted SKU to active catalog item"
                            className="mt-1 h-9 w-full rounded-lg border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsEditingProposal(false)}
                            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isSavingProposal}
                            className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                          >
                            {isSavingProposal ? 'Saving & Revalidating...' : 'Save & Revalidate'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        {/* Customer & Header Details */}
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                          <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3.5 space-y-1">
                            <p className="font-semibold text-slate-300">Verified Customer</p>
                            <p className="text-sm font-medium text-slate-100">
                              {detail.approval.customer?.company_name ??
                                effectiveProposal.customer_name ??
                                'Unassigned'}
                            </p>
                            <p className="font-mono text-slate-400">
                              {detail.approval.customer?.customer_code ??
                                effectiveProposal.customer_reference ??
                                'No customer code'}
                            </p>
                            {effectiveProposal.customer_email && (
                              <p className="font-mono text-slate-400">
                                {effectiveProposal.customer_email}
                              </p>
                            )}
                          </div>
                          <div className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3.5 space-y-1">
                            <p className="font-semibold text-slate-300">Delivery & Order Terms</p>
                            <p className="text-slate-200">
                              Target Delivery:{' '}
                              <span className="font-mono">
                                {effectiveProposal.expected_delivery_date ?? 'Unspecified'}
                              </span>
                            </p>
                            <p className="text-slate-300">
                              Address: {effectiveProposal.delivery_address ?? '—'}
                            </p>
                            {effectiveProposal.delivery_notes && (
                              <p className="text-slate-400">{effectiveProposal.delivery_notes}</p>
                            )}
                          </div>
                        </div>

                        {/* Line Items Table */}
                        <div className="overflow-x-auto rounded-lg border border-slate-800/80 bg-[#0A101E]">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-800/80 text-slate-400">
                                <th className="px-3 py-2.5 font-medium">Product / SKU</th>
                                <th className="px-3 py-2.5 font-medium">Mapping</th>
                                <th className="px-3 py-2.5 text-right font-medium">Qty</th>
                                <th className="px-3 py-2.5 text-right font-medium">Unit Price</th>
                                <th className="px-3 py-2.5 text-right font-medium">Line Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {effectiveProposal.items.map((item, idx) => (
                                <tr key={idx}>
                                  <td className="px-3 py-2.5">
                                    <p className="font-medium text-slate-100">
                                      {item.product_name}
                                    </p>
                                    <p className="font-mono text-[11px] text-slate-400">
                                      {item.sku ?? 'No SKU'}
                                    </p>
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <StatusIndicator
                                      label={item.product_id ? 'Catalog Linked' : 'Unmapped'}
                                      tone={item.product_id ? 'success' : 'danger'}
                                    />
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-100">
                                    {formatNumber(item.quantity)} {item.unit ?? ''}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-200">
                                    {formatMoneyAmount(item.unit_price, effectiveProposal.currency)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-100">
                                    {item.unit_price !== null
                                      ? formatMoneyAmount(
                                          item.unit_price * item.quantity,
                                          effectiveProposal.currency
                                        )
                                      : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}

                    {/* Remaining Live Issues */}
                    {detail.liveValidation && detail.liveValidation.report.issues.length > 0 && (
                      <div className="space-y-2 text-xs">
                        <p className="font-semibold text-slate-200">
                          Active Deterministic Validation Findings (
                          {detail.liveValidation.report.issues.length})
                        </p>
                        <div className="space-y-1.5">
                          {detail.liveValidation.report.issues.slice(0, 6).map((issue) => (
                            <div
                              key={issue.id}
                              className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#0A101E] px-3 py-2"
                            >
                              <div>
                                <p className="font-medium text-slate-200">{issue.description}</p>
                                <p className="text-[11px] text-slate-400">
                                  {issue.suggested_action}
                                </p>
                              </div>
                              <StatusIndicator
                                label={issue.severity}
                                tone={
                                  issue.severity === 'Critical'
                                    ? 'danger'
                                    : issue.severity === 'Warning'
                                      ? 'warning'
                                      : 'info'
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Human Decision Gate */}
                    {canDecideSelected && (
                      <form
                        onSubmit={(e) => void handleSubmitDecision(e)}
                        className="space-y-3 rounded-lg border border-slate-800 bg-[#0A101E] p-4 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">
                            Human Decision Gate
                          </span>
                          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] p-1">
                            {(['Approve', 'Request Changes', 'Reject'] as const).map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setDecisionMode(mode)}
                                className={cn(
                                  'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                                  decisionMode === mode
                                    ? mode === 'Approve'
                                      ? 'bg-emerald-600/25 text-emerald-200'
                                      : mode === 'Reject'
                                        ? 'bg-rose-600/25 text-rose-200'
                                        : 'bg-amber-600/25 text-amber-200'
                                    : 'text-slate-400 hover:text-slate-200'
                                )}
                              >
                                {mode}
                              </button>
                            ))}
                          </div>
                        </div>

                        {dualControlAppliesToSelected && isSameSubmitterOnSelected && (
                          <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 p-3 text-amber-200">
                            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                            <span>
                              Dual-control policy active above{' '}
                              {formatMoneyAmount(
                                policy?.require_dual_control_above_amount,
                                effectiveProposal.currency
                              )}
                              . Another reviewer must approve this submission.
                            </span>
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor="decision-reason"
                            className="block font-medium text-slate-300"
                          >
                            {decisionMode === 'Approve'
                              ? 'Approval Rationale (Optional)'
                              : decisionMode === 'Reject'
                                ? 'Rejection Reason (Required)'
                                : 'Requested Changes (Required)'}
                          </label>
                          <textarea
                            id="decision-reason"
                            rows={2}
                            required={decisionMode !== 'Approve'}
                            value={decisionReason}
                            onChange={(e) => setDecisionReason(e.target.value)}
                            placeholder={
                              decisionMode === 'Approve'
                                ? 'Confirmed customer mapping, SKU availability, and order pricing.'
                                : 'Provide clear instructions for the audit trail...'
                            }
                            className="mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                          />
                        </div>

                        {decisionMode === 'Approve' && (
                          <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                            <input
                              type="checkbox"
                              checked={confirmApprovalChecked}
                              onChange={(e) => setConfirmApprovalChecked(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-700 bg-[#070B14] text-emerald-500"
                            />
                            <span>
                              I confirm this order proposal is accurate and authorized for
                              controlled order execution.
                            </span>
                          </label>
                        )}

                        <div className="flex justify-end">
                          <button
                            type="submit"
                            disabled={
                              isSubmittingDecision ||
                              (decisionMode === 'Approve' &&
                                (!confirmApprovalChecked ||
                                  (dualControlAppliesToSelected && isSameSubmitterOnSelected))) ||
                              (decisionMode !== 'Approve' && decisionReason.trim().length < 3)
                            }
                            className={cn(
                              'rounded-lg px-4 py-2 text-xs font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                              decisionMode === 'Approve'
                                ? 'bg-emerald-600 hover:bg-emerald-500'
                                : decisionMode === 'Reject'
                                  ? 'bg-rose-600 hover:bg-rose-500'
                                  : 'bg-amber-600 hover:bg-amber-500'
                            )}
                          >
                            {isSubmittingDecision ? 'Recording...' : `Submit ${decisionMode}`}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Controlled Order Execution Gate */}
                    {canExecuteSelected && (
                      <div className="space-y-3 rounded-lg border border-blue-500/35 bg-blue-950/15 p-4 text-xs">
                        <div className="flex items-start gap-2.5">
                          <Play className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" />
                          <div>
                            <p className="font-semibold text-blue-200">
                              Controlled Post-Approval Order Execution
                            </p>
                            <p className="mt-0.5 text-slate-300">
                              Re-validates stock with row locks, creates the verified B2B order,
                              {policy?.reserve_stock_on_execution
                                ? ' reserves inventory and writes ledger entries,'
                                : ' applies configured backorder policy,'}{' '}
                              and prepares an order confirmation draft.
                            </p>
                          </div>
                        </div>

                        <label className="flex cursor-pointer items-center gap-2 text-slate-200">
                          <input
                            type="checkbox"
                            checked={confirmExecuteChecked}
                            onChange={(e) => setConfirmExecuteChecked(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-slate-700 bg-[#070B14] text-blue-500"
                          />
                          <span>
                            Confirm transactional creation of verified B2B order and inventory
                            reservation.
                          </span>
                        </label>

                        <div className="flex justify-end">
                          <button
                            type="button"
                            disabled={!confirmExecuteChecked || isExecutingOrder}
                            onClick={() => void handleExecuteOrder()}
                            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isExecutingOrder
                                ? 'Executing Order...'
                                : 'Execute Approved Order'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Confirmation Email Draft */}
                    {detail.orderExecutionRecord?.email_draft && (
                      <div className="space-y-3 rounded-lg border border-slate-800/80 bg-[#0A101E] p-4 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-slate-100">
                            <Mail className="h-4 w-4 text-blue-400" aria-hidden="true" />
                            <span>Order Confirmation Email Draft</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                void handleCopyEmailDraft(
                                  `Subject: ${detail.orderExecutionRecord!.email_draft.subject}\n\n${detail.orderExecutionRecord!.email_draft.body}`
                                )
                              }
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-[#131C31] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-blue-500/50"
                            >
                              <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                              <span>Copy Draft</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSendingEmail}
                              onClick={() => void handleAttemptSendEmail()}
                              className="rounded border border-slate-700 bg-[#131C31] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-600 disabled:opacity-50"
                            >
                              {isSendingEmail ? 'Checking...' : 'Check Outbound Send'}
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-amber-200/90">
                          {detail.orderExecutionRecord.email_draft.providerStatusMessage}
                        </p>
                        <p className="font-mono text-[11px] text-slate-300">
                          To: {detail.orderExecutionRecord.email_draft.recipientEmail ?? 'No recipient email on customer record'}
                        </p>
                        <p className="font-medium text-slate-200">
                          Subject: {detail.orderExecutionRecord.email_draft.subject}
                        </p>
                        <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded border border-slate-800 bg-[#070B14] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                          {detail.orderExecutionRecord.email_draft.body}
                        </pre>
                      </div>
                    )}
                  </div>
                </SurfaceCard>
              </div>

              {/* Right Column: Audit Decisions, Comments & Execution Timeline */}
              <div className="space-y-6">
                <SurfaceCard title="Audit Decisions & Edit History" subtitle="Append-only timeline">
                  <div className="space-y-3 text-xs">
                    {detail.decisions.length === 0 ? (
                      <p className="text-slate-400">No decisions recorded yet.</p>
                    ) : (
                      detail.decisions.map((dec) => (
                        <div
                          key={dec.id}
                          className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-slate-100">
                              {dec.decision_type}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {formatDateTime(dec.created_at)}
                            </span>
                          </div>
                          {dec.reason && <p className="text-slate-300">{dec.reason}</p>}
                          <p className="text-[11px] text-slate-400">
                            {dec.actor?.full_name || dec.actor?.email || 'Operator'} ({dec.actor_role})
                          </p>
                        </div>
                      ))
                    )}

                    {detail.approval.edit_history.length > 0 && (
                      <div className="border-t border-slate-800/80 pt-3 space-y-2">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-300">
                          <History className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
                          <span>Proposal Edits ({detail.approval.edit_history.length})</span>
                        </div>
                        {detail.approval.edit_history.map((entry, idx) => (
                          <div
                            key={idx}
                            className="rounded border border-slate-800/70 bg-[#070B14] p-2.5 text-[11px]"
                          >
                            <p className="text-slate-200">{entry.summary}</p>
                            <p className="mt-0.5 font-mono text-slate-500">
                              {entry.editedByEmail ?? 'Reviewer'} · {formatDateTime(entry.editedAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </SurfaceCard>

                <SurfaceCard title={`Review Comments (${detail.comments.length})`}>
                  <div className="space-y-3 text-xs">
                    <div className="max-h-60 space-y-2 overflow-y-auto">
                      {detail.comments.length === 0 ? (
                        <p className="text-slate-400">No review notes posted yet.</p>
                      ) : (
                        detail.comments.map((comment) => (
                          <div
                            key={comment.id}
                            className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-blue-300">
                                {comment.comment_type}
                              </span>
                              <span className="font-mono text-slate-500">
                                {formatDateTime(comment.created_at)}
                              </span>
                            </div>
                            <p className="text-slate-200">{comment.body}</p>
                            <p className="text-[11px] text-slate-400">
                              {comment.author?.full_name || comment.author?.email || 'Operator'}
                            </p>
                          </div>
                        ))
                      )}
                    </div>

                    <form onSubmit={(e) => void handlePostComment(e)} className="space-y-2 pt-2">
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Add an internal review note..."
                        aria-label="Add review comment"
                        className="w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isPostingComment || !commentBody.trim()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/50 disabled:opacity-50"
                        >
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{isPostingComment ? 'Posting...' : 'Post Comment'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                </SurfaceCard>
              </div>
            </div>
          )}
        </div>
      )}

      {sectionTab === 'executions' && (
        <div className="space-y-6">
          <SurfaceCard
            title="Modular Post-Approval Automation Pipeline"
            subtitle="Deterministic steps executed sequentially only after explicit human approval"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-5 text-xs">
              {actionsRegistry.map((action) => (
                <div
                  key={action.action_key}
                  className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono text-blue-300">Step {action.step_order}</span>
                    <StatusIndicator
                      label={action.is_enabled ? 'Enabled' : 'Disabled'}
                      tone={action.is_enabled ? 'success' : 'neutral'}
                    />
                  </div>
                  <p className="font-semibold text-slate-100">{action.name}</p>
                  <p className="text-[11px] text-slate-400">{action.description}</p>
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard
            title={`Automation Execution History (${executionsList.length})`}
            subtitle="Idempotent execution attempts with rollback safety and manual retry"
            noPadding
          >
            <DataTable
              columns={executionColumns}
              rows={executionsList}
              rowKey={(row) => row.id}
              isLoading={isLoadingExecutions}
              emptyTitle="No post-approval executions yet"
              emptyDescription="Approve a validated order proposal in the Approval Queue and click Execute Approved Order."
            />
          </SurfaceCard>
        </div>
      )}

      {sectionTab === 'policy' && policy && (
        <SurfaceCard
          title="Organization Approval & Execution Policy"
          subtitle="Configure RBAC approval authority, maker-checker dual control, and inventory reservation behavior"
          headerAction={<Settings2 className="h-4 w-4 text-blue-400" aria-hidden="true" />}
        >
          <form onSubmit={(e) => void handleSavePolicy(e)} className="space-y-5 text-xs max-w-2xl">
            {!permissions?.canManagePolicy && (
              <div className="rounded-lg border border-slate-800 bg-[#0A101E] p-3 text-slate-300">
                Only organization <span className="font-semibold text-slate-100">Owners</span> or{' '}
                <span className="font-semibold text-slate-100">Admins</span> can modify approval
                governance settings.
              </div>
            )}

            <div className="space-y-3 rounded-lg border border-slate-800/80 bg-[#0A101E] p-4">
              <p className="font-semibold text-slate-100">Role Approval Permissions</p>
              <label className="flex cursor-pointer items-center justify-between gap-4">
                <span className="text-slate-300">
                  Allow <strong className="text-slate-100">Manager</strong> role to edit, approve,
                  and execute orders
                </span>
                <input
                  type="checkbox"
                  disabled={!permissions?.canManagePolicy || isSavingPolicy}
                  checked={policyAllowManager}
                  onChange={(e) => setPolicyAllowManager(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-[#070B14] text-blue-500"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-4">
                <span className="text-slate-300">
                  Allow <strong className="text-slate-100">Member</strong> role to edit, approve,
                  and execute orders
                </span>
                <input
                  type="checkbox"
                  disabled={!permissions?.canManagePolicy || isSavingPolicy}
                  checked={policyAllowMember}
                  onChange={(e) => setPolicyAllowMember(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-700 bg-[#070B14] text-blue-500"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="dual-control-amount" className="block font-medium text-slate-300">
                  Dual-Control Threshold Amount (Optional)
                </label>
                <input
                  id="dual-control-amount"
                  type="number"
                  min={0}
                  step="0.01"
                  disabled={!permissions?.canManagePolicy || isSavingPolicy}
                  value={policyDualControlInput}
                  onChange={(e) => setPolicyDualControlInput(e.target.value)}
                  placeholder="Leave blank to disable"
                  className="mt-1.5 h-9 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 font-mono text-xs text-slate-100"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Orders exceeding this total require an approver different from the submitter.
                </p>
              </div>

              <div>
                <label htmlFor="backorder-policy" className="block font-medium text-slate-300">
                  Stock Shortfall Handling
                </label>
                <select
                  id="backorder-policy"
                  disabled={!permissions?.canManagePolicy || isSavingPolicy}
                  value={policyBackorder}
                  onChange={(e) => setPolicyBackorder(e.target.value as BackorderPolicy)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-slate-700 bg-[#0A101E] px-3 text-xs text-slate-100"
                >
                  <option value="Block">Block execution if stock is insufficient</option>
                  <option value="Allow Pending Without Reservation">
                    Allow Pending order without stock reservation
                  </option>
                </select>
              </div>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-slate-800/80 bg-[#0A101E] p-4">
              <span className="text-slate-300">
                Reserve inventory stock automatically upon order execution
              </span>
              <input
                type="checkbox"
                disabled={!permissions?.canManagePolicy || isSavingPolicy}
                checked={policyReserveStock}
                onChange={(e) => setPolicyReserveStock(e.target.checked)}
                className="h-4 w-4 rounded border-slate-700 bg-[#070B14] text-blue-500"
              />
            </label>

            {permissions?.canManagePolicy && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingPolicy}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {isSavingPolicy ? 'Saving Policy...' : 'Save Approval Policy'}
                </button>
              </div>
            )}
          </form>
        </SurfaceCard>
      )}
    </div>
  );
}
