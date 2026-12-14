import { useCallback, useEffect, useState } from 'react';
import { GitBranch, RefreshCw } from 'lucide-react';
import { ValidationReportPanel, getWorkflowStageTone } from '../components/ai/ValidationReportPanel';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import { approvalsService } from '../services/approvalsService';
import { validationService } from '../services/validationService';
import type {
  AppRouteId,
  WorkflowDefinitionRecord,
  WorkflowExecutionListItem,
  WorkflowValidationBundleResponse,
} from '../types';
import { cn, formatDateTime } from '../utilities/formatters';

interface WorkflowsPageProps {
  onNavigate?: (routeId: AppRouteId) => void;
}

export function WorkflowsPage({ onNavigate }: WorkflowsPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const organizationId = activeOrganization?.id ?? '';
  const accessToken = session?.access_token ?? '';
  const canOperate =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  const [definitions, setDefinitions] = useState<WorkflowDefinitionRecord[]>([]);
  const [executions, setExecutions] = useState<WorkflowExecutionListItem[]>([]);
  const [totalExecutions, setTotalExecutions] = useState(0);
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedBundle, setSelectedBundle] =
    useState<WorkflowValidationBundleResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isRunningValidation, setIsRunningValidation] = useState(false);
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);
  const [submittedApprovalId, setSubmittedApprovalId] = useState<string | null>(null);

  const fetchWorkflows = useCallback(async () => {
    if (!organizationId || !accessToken) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const [defsRes, execsRes] = await Promise.all([
        validationService.listWorkflowDefinitions({ organizationId, accessToken }),
        validationService.listWorkflowExecutions({
          organizationId,
          accessToken,
          pageSize: 25,
          status: statusFilter,
        }),
      ]);
      setDefinitions(defsRes.items);
      setExecutions(execsRes.items);
      setTotalExecutions(execsRes.total);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load organization workflows.';
      setLoadError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [organizationId, accessToken, statusFilter]);

  useEffect(() => {
    setSelectedBundle(null);
    void fetchWorkflows();
  }, [fetchWorkflows]);

  const handleInspectExecution = async (executionId: string) => {
    if (!organizationId || !accessToken) return;
    setIsLoadingDetail(true);
    setSubmittedApprovalId(null);
    try {
      const detail = await validationService.getWorkflowExecutionDetail({
        organizationId,
        executionId,
        accessToken,
      });
      setSelectedBundle(detail);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to load workflow execution report.';
      showToast({
        title: 'Load failed',
        description: msg,
        tone: 'error',
      });
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleRunOrRetry = async (documentId: string, executionId?: string) => {
    if (!canOperate || isRunningValidation) return;
    setIsRunningValidation(true);
    try {
      const updated = executionId
        ? await validationService.retryWorkflowExecution({
            organizationId,
            executionId,
            accessToken,
          })
        : await validationService.runDocumentValidation({
            organizationId,
            documentId,
            accessToken,
            forceRerun: true,
          });
      setSelectedBundle(updated);
      showToast({
        title: `Workflow ${updated.execution?.status ?? 'completed'}`,
        description: `Execution attempt #${updated.execution?.attempt_number ?? 1} saved.`,
        tone: updated.execution?.status === 'Validated' ? 'success' : 'warning',
      });
      void fetchWorkflows();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Workflow retry failed.';
      showToast({
        title: 'Workflow action failed',
        description: msg,
        tone: 'error',
      });
    } finally {
      setIsRunningValidation(false);
    }
  };

  const handleSubmitForApproval = async (documentId: string) => {
    if (!organizationId || !accessToken || isSubmittingApproval) return;
    setIsSubmittingApproval(true);
    try {
      const res = await approvalsService.submitForApproval({
        organizationId,
        accessToken,
        documentId,
      });
      setSubmittedApprovalId(res.approval.id);
      showToast({
        title: res.alreadySubmitted
          ? 'Already in Approval Queue'
          : 'Submitted for Human Approval',
        description: 'Proposal is available for review in the Approvals Center.',
        tone: 'success',
      });
    } catch (err) {
      showToast({
        title: 'Approval submission failed',
        description: err instanceof Error ? err.message : 'Unable to submit for approval.',
        tone: 'error',
      });
    } finally {
      setIsSubmittingApproval(false);
    }
  };

  const columns: Array<DataTableColumn<WorkflowExecutionListItem>> = [
    {
      key: 'document',
      header: 'Document / Source',
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-100">{row.document_filename}</p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-400">
            {row.document_source_type.toUpperCase()} · Ext v{row.extraction_version} · Attempt #
            {row.attempt_number}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Workflow Stage',
      render: (row) => (
        <StatusIndicator label={row.status} tone={getWorkflowStageTone(row.status)} />
      ),
    },
    {
      key: 'findings',
      header: 'Findings',
      render: (row) => (
        <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
          <span className="text-rose-300">{row.critical_count}C</span>
          <span className="text-amber-300">{row.warning_count}W</span>
          <span className="text-blue-300">{row.info_count}I</span>
        </div>
      ),
    },
    {
      key: 'ai',
      header: 'Gemini Analysis',
      render: (row) => (
        <span className="text-xs text-slate-300">{row.ai_analysis_status ?? 'Pending'}</span>
      ),
    },
    {
      key: 'started',
      header: 'Started',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400">
          {formatDateTime(row.started_at)}
        </span>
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
            onClick={() => void handleInspectExecution(row.id)}
            className="rounded-md border border-slate-700 bg-[#131C31] px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-blue-500/50 hover:text-white whitespace-nowrap shrink-0"
          >
            Inspect Report
          </button>
          {canOperate && row.status === 'Failed' && (
            <button
              type="button"
              disabled={isRunningValidation}
              onClick={() => void handleRunOrRetry(row.document_id, row.id)}
              className="rounded-md border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-200 transition-colors hover:bg-amber-950/50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Retry
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Agent Validation Workflows"
        description="Modular multi-agent validation pipelines checking extracted order proposals against live customer, product, pricing, and inventory records."
      />

      {loadError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/35 bg-amber-950/25 p-4 text-xs text-amber-100"
        >
          {loadError}
        </div>
      )}

      {definitions.length > 0 && (
        <div className="grid grid-cols-1 gap-4">
          {definitions.map((def) => (
            <SurfaceCard
              key={def.id}
              title={def.name}
              subtitle={`${def.workflow_key} · v${def.version}`}
              headerAction={
                <StatusIndicator
                  label={def.is_active ? 'Active' : 'Paused'}
                  tone={def.is_active ? 'success' : 'neutral'}
                />
              }
            >
              <div className="space-y-3 text-xs">
                {def.description && <p className="text-slate-300">{def.description}</p>}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                  {def.stages.map((st) => (
                    <div
                      key={st.order}
                      className="rounded-lg border border-slate-800/80 bg-[#0A101E] p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono text-blue-300">Stage {st.order}</span>
                        <span className="font-semibold text-slate-200">{st.stage}</span>
                      </div>
                      <p className="font-mono text-[11px] text-violet-300">{st.agent}</p>
                      <p className="text-[11px] text-slate-400">{st.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            </SurfaceCard>
          ))}
        </div>
      )}

      <SurfaceCard
        title={`Workflow Execution History (${totalExecutions})`}
        subtitle="Organization-isolated validation runs with idempotency tracking and deterministic reports"
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter workflow executions by status"
              className="rounded-lg border border-slate-700 bg-[#0A101E] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Stages</option>
              <option value="Received">Received</option>
              <option value="Extraction Ready">Extraction Ready</option>
              <option value="Validating">Validating</option>
              <option value="Validated">Validated</option>
              <option value="Needs Review">Needs Review</option>
              <option value="Rejected">Rejected</option>
              <option value="Failed">Failed</option>
            </select>
            <button
              type="button"
              onClick={() => void fetchWorkflows()}
              disabled={isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:text-white"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </button>
          </div>
        }
        noPadding
      >
        <DataTable
          columns={columns}
          rows={executions}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          emptyTitle="No validation workflow executions yet"
          emptyDescription="Go to AI Processing, inspect an extracted PDF or email order, and run Validation to see agent trace logs and structured validation reports here."
        />
      </SurfaceCard>

      {(isLoadingDetail || selectedBundle) && (
        <SurfaceCard
          title={
            selectedBundle?.document?.original_filename
              ? `Validation Report: ${selectedBundle.document.original_filename}`
              : 'Workflow Validation Report'
          }
          subtitle="Detailed deterministic business checks, Layer B Gemini summary, and workflow agent trace"
          headerAction={
            <GitBranch className="h-4 w-4 text-blue-400" aria-hidden="true" />
          }
        >
          <ValidationReportPanel
            bundle={selectedBundle}
            isLoading={isLoadingDetail}
            isRunningValidation={isRunningValidation}
            canOperate={canOperate}
            extractionReady={Boolean(selectedBundle?.execution)}
            onRunValidation={(forceRerun) => {
              const docId = selectedBundle?.execution?.document_id;
              if (docId) {
                void handleRunOrRetry(docId, forceRerun ? undefined : selectedBundle?.execution?.id);
              }
            }}
            onRetryExecution={(execId) => {
              const docId = selectedBundle?.execution?.document_id;
              if (docId) {
                void handleRunOrRetry(docId, execId);
              }
            }}
            onSubmitForApproval={(docId) => void handleSubmitForApproval(docId)}
            isSubmittingApproval={isSubmittingApproval}
            submittedApprovalId={submittedApprovalId}
            onOpenApprovals={onNavigate ? () => onNavigate('approvals') : undefined}
          />
        </SurfaceCard>
      )}
    </div>
  );
}
