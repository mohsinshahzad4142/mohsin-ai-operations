import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FileSearch,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { ErrorState } from '../components/ui/StateViews';
import { StatusIndicator, type SemanticTone } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import { auditService } from '../services/auditService';
import type { AuditLogItem, AuditLogOutcome, AuditLogsResponse } from '../types';
import { formatDateTime, formatNumber } from '../utilities/formatters';

const BASE_CATEGORIES = [
  { value: 'all', label: 'All categories' },
  { value: 'order', label: 'Orders' },
  { value: 'inventory', label: 'Inventory' },
  { value: 'product', label: 'Products' },
  { value: 'customer', label: 'Customers' },
  { value: 'document', label: 'Documents & Email' },
  { value: 'ai', label: 'AI Processing' },
  { value: 'workflow', label: 'Validation Workflows' },
  { value: 'approval', label: 'Human Approvals' },
  { value: 'automation', label: 'Automation Executions' },
  { value: 'organization', label: 'Organization & Governance' },
  { value: 'auth', label: 'Authentication' },
  { value: 'export', label: 'Data Exports' },
];

const ENTITY_TYPE_OPTIONS = [
  { value: 'all', label: 'All entities' },
  { value: 'order', label: 'Order' },
  { value: 'customer', label: 'Customer' },
  { value: 'product', label: 'Product' },
  { value: 'inventory_item', label: 'Inventory Item' },
  { value: 'document', label: 'Document' },
  { value: 'workflow_execution', label: 'Workflow Execution' },
  { value: 'approval_request', label: 'Approval Request' },
  { value: 'automation_execution', label: 'Automation Execution' },
  { value: 'approval_policy', label: 'Approval Policy' },
  { value: 'organization', label: 'Organization' },
  { value: 'organization_invitation', label: 'Invitation' },
  { value: 'user_session', label: 'User Session' },
  { value: 'ai_endpoint', label: 'AI Endpoint' },
];

function getOutcomeTone(outcome: AuditLogOutcome): SemanticTone {
  switch (outcome) {
    case 'success':
      return 'success';
    case 'warning':
      return 'warning';
    case 'failure':
      return 'danger';
    default:
      return 'info';
  }
}

function getOutcomeLabel(outcome: AuditLogOutcome): string {
  switch (outcome) {
    case 'success':
      return 'Success';
    case 'warning':
      return 'Warning';
    case 'failure':
      return 'Failure';
    default:
      return 'Recorded';
  }
}

export function ActivityLogsPage() {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [searchInput, setSearchInput] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [category, setCategory] = useState<string>('all');
  const [outcome, setOutcome] = useState<string>('all');
  const [entityType, setEntityType] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [refreshToken, setRefreshToken] = useState<number>(0);

  const [data, setData] = useState<AuditLogsResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<AuditLogItem | null>(null);

  const canViewSecurity = activeRole === 'Owner' || activeRole === 'Admin';
  const canExport = activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (category === 'security' && !canViewSecurity) {
      setCategory('all');
    }
  }, [canViewSecurity, category]);

  const loadAuditLogs = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await auditService.listAuditLogs({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          filters: {
            search,
            category,
            outcome,
            entityType,
            dateFrom: dateFrom || undefined,
            dateTo: dateTo || undefined,
            page,
            pageSize: 25,
          },
          signal,
        });
        setData(res);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to retrieve audit logs.');
      } finally {
        setIsLoading(false);
      }
    },
    [activeOrganization?.id, category, dateFrom, dateTo, entityType, outcome, page, search, session?.access_token]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAuditLogs(controller.signal);
    return () => controller.abort();
  }, [loadAuditLogs, refreshToken]);

  const handleExportCsv = async () => {
    if (!session?.access_token || !activeOrganization?.id || !canExport) return;
    setIsExporting(true);
    try {
      const filename = await auditService.exportAuditLogsCsv({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        filters: {
          search,
          category,
          outcome,
          entityType,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        },
      });
      showToast({
        tone: 'success',
        title: 'Audit log export ready',
        description: `Downloaded ${filename} and recorded export event.`,
      });
      setRefreshToken((n) => n + 1);
    } catch (err: unknown) {
      showToast({
        tone: 'error',
        title: 'Audit export failed',
        description: err instanceof Error ? err.message : 'Unable to export audit logs.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setCategory('all');
    setOutcome('all');
    setEntityType('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const categoryOptions = canViewSecurity
    ? [
        ...BASE_CATEGORIES.slice(0, 12),
        { value: 'security', label: 'Security & Rate Limits' },
        ...BASE_CATEGORIES.slice(12),
      ]
    : BASE_CATEGORIES;

  const columns: Array<DataTableColumn<AuditLogItem>> = [
    {
      key: 'created_at',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
          {formatDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: 'event',
      header: 'Domain & Event',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-medium text-slate-200">{row.event_type}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {row.category} · {row.entity_type}
          </p>
        </div>
      ),
    },
    {
      key: 'summary',
      header: 'Operational Summary',
      render: (row) => (
        <div className="max-w-md">
          <p className="text-xs font-medium text-slate-100">{row.summary}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {row.actor_name ?? 'System'}
            {row.actor_role ? ` (${row.actor_role})` : ''}
            {row.entity_id ? ` · ID ${row.entity_id.slice(0, 8)}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'outcome',
      header: 'Outcome',
      render: (row) => (
        <StatusIndicator label={getOutcomeLabel(row.outcome)} tone={getOutcomeTone(row.outcome)} />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit & Activity Logs"
        description="Append-only chronological audit trail across authentication, customer/inventory mutations, orders, AI calls, approvals, and exports."
        dataContextLabel={`${activeOrganization?.name ?? 'Organization'} · Append-Only Audit Trail · Role: ${activeRole ?? 'Member'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRefreshToken((n) => n + 1)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-700/90 bg-[#0D1424] px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-800/70 whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Refresh</span>
            </button>
            {canExport && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={isExporting || isLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isExporting ? 'Exporting...' : 'Export CSV'}</span>
              </button>
            )}
          </div>
        }
      />

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Matching Events"
          value={data ? formatNumber(data.summary.totalMatching) : '—'}
          detail="Filtered append-only organization records"
          icon={FileSearch}
          accent="blue"
          isLoading={isLoading && !data}
        />
        <KpiMetricCard
          label="Recorded Failures"
          value={data ? formatNumber(data.summary.failureCount) : '—'}
          detail="Blocked or failed operations in workspace"
          icon={AlertTriangle}
          accent={data && data.summary.failureCount > 0 ? 'amber' : 'neutral'}
          isLoading={isLoading && !data}
        />
        <KpiMetricCard
          label="Warnings & Blocks"
          value={data ? formatNumber(data.summary.warningCount) : '—'}
          detail="Policy blocks, rejections, or alerts"
          icon={ShieldAlert}
          isLoading={isLoading && !data}
        />
        <KpiMetricCard
          label="Security Events"
          value={
            canViewSecurity
              ? data?.summary.securityCount !== null && data?.summary.securityCount !== undefined
                ? formatNumber(data.summary.securityCount)
                : '—'
              : 'Restricted'
          }
          detail={
            canViewSecurity
              ? 'Rate-limit & security events (Owner/Admin)'
              : 'Security events visible only to Owner and Admin'
          }
          icon={Shield}
          accent={canViewSecurity ? 'violet' : 'neutral'}
          isLoading={isLoading && !data}
        />
      </div>

      {/* Filters */}
      <SurfaceCard>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <label className="flex flex-col gap-1 text-xs text-slate-400 lg:col-span-2">
            <span>Search Events</span>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Event type, summary, entity ID..."
                className="w-full rounded-lg border border-slate-800 bg-[#090F1D] py-2 pl-9 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-400">
            <span>Category</span>
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              {categoryOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-400">
            <span>Outcome</span>
            <select
              value={outcome}
              onChange={(e) => {
                setOutcome(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All outcomes</option>
              <option value="success">Success</option>
              <option value="warning">Warning</option>
              <option value="failure">Failure</option>
              <option value="info">Recorded / Info</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-400">
            <span>Entity Type</span>
            <select
              value={entityType}
              onChange={(e) => {
                setEntityType(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              {ENTITY_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col justify-end">
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
            >
              Reset Filters
            </button>
          </div>

          <label className="flex flex-col gap-1 text-xs text-slate-400">
            <span>From Date</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            />
          </label>

          <label className="flex flex-col gap-1 text-xs text-slate-400">
            <span>To Date</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            />
          </label>
        </div>
      </SurfaceCard>

      {error ? (
        <SurfaceCard>
          <ErrorState
            title="Unable to load audit logs"
            description={error}
            onRetry={() => setRefreshToken((n) => n + 1)}
          />
        </SurfaceCard>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <SurfaceCard
            title="Audit Event Stream"
            subtitle={
              data
                ? `Page ${data.page} of ${data.totalPages} · ${formatNumber(data.total)} events · Select any row to inspect redacted metadata`
                : 'Loading organization audit events...'
            }
            noPadding
            className={selectedEvent ? 'lg:col-span-2' : 'lg:col-span-3'}
          >
            <DataTable
              columns={columns}
              rows={data?.items ?? []}
              rowKey={(row) => row.id}
              isLoading={isLoading}
              onRowClick={(row) => setSelectedEvent(row)}
              emptyTitle="No audit events match your filters"
              emptyDescription="Perform workspace actions or clear active filters to inspect audit activity."
              emptyActionLabel="Clear Audit Filters"
              onEmptyAction={resetFilters}
            />

            {data && data.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  Page {data.page} / {data.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="rounded-md border border-slate-800 bg-[#090F1D] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={data.page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-md border border-slate-800 bg-[#090F1D] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </SurfaceCard>

          {selectedEvent && (
            <SurfaceCard
              title="Event Inspector"
              subtitle={selectedEvent.event_type}
              headerAction={
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  aria-label="Close event inspector"
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              }
            >
              <div className="space-y-4 text-xs">
                <div>
                  <p className="text-slate-400">Summary</p>
                  <p className="mt-1 font-medium text-slate-100">{selectedEvent.summary}</p>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-slate-800/80 pt-3">
                  <div>
                    <p className="text-slate-400">Outcome</p>
                    <div className="mt-1">
                      <StatusIndicator
                        label={getOutcomeLabel(selectedEvent.outcome)}
                        tone={getOutcomeTone(selectedEvent.outcome)}
                      />
                    </div>
                  </div>
                  <div>
                    <p className="text-slate-400">Category</p>
                    <p className="mt-1 font-mono text-slate-200">{selectedEvent.category}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Actor</p>
                    <p className="mt-1 text-slate-200">{selectedEvent.actor_name ?? 'System'}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Actor Role</p>
                    <p className="mt-1 font-mono text-slate-200">
                      {selectedEvent.actor_role ?? '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Entity Type</p>
                    <p className="mt-1 font-mono text-slate-200">{selectedEvent.entity_type}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">Entity ID</p>
                    <p className="mt-1 truncate font-mono text-slate-300">
                      {selectedEvent.entity_id ?? '—'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-800/80 pt-3 space-y-1.5">
                  <p className="text-slate-400">Timestamp</p>
                  <p className="font-mono text-slate-200 tabular-nums">
                    {selectedEvent.created_at}
                  </p>
                  <p className="pt-1 text-slate-400">Correlation ID</p>
                  <p className="truncate font-mono text-slate-300">
                    {selectedEvent.correlation_id ?? 'Unavailable'}
                  </p>
                </div>

                <div className="border-t border-slate-800/80 pt-3">
                  <p className="text-slate-400 mb-2">Redacted Event Metadata</p>
                  <pre className="max-h-64 overflow-auto rounded-lg border border-slate-800 bg-[#080D1A] p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    {JSON.stringify(selectedEvent.metadata ?? {}, null, 2)}
                  </pre>
                </div>
              </div>
            </SurfaceCard>
          )}
        </div>
      )}
    </div>
  );
}
