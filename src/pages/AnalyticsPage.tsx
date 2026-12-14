import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bot,
  Clock,
  Cpu,
  Download,
  Package,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton, EmptyState, ErrorState } from '../components/ui/StateViews';
import { StatusIndicator, type SemanticTone } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import { analyticsService } from '../services/analyticsService';
import { customerService } from '../services/customerService';
import type {
  AiUsageLogRecord,
  AiUsageResponse,
  AnalyticsGranularity,
  Customer,
  OrganizationAnalyticsResponse,
} from '../types';
import { cn, formatDateTime, formatNumber, formatPercent } from '../utilities/formatters';

type AnalyticsTab = 'business' | 'ai-usage';

const ORDER_STATUS_OPTIONS = [
  'all',
  'Draft',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const AI_FEATURE_OPTIONS = [
  { value: 'all', label: 'All features' },
  { value: 'order_extraction', label: 'Order extraction' },
  { value: 'order_validation', label: 'Order validation' },
  { value: 'chat', label: 'Operations assistant' },
  { value: 'inventory_analysis', label: 'Inventory analysis' },
  { value: 'operation_summary', label: 'Operation summary' },
];

function getIsoDaysAgo(daysAgo: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysAgo));
  return d.toISOString().slice(0, 10);
}

function formatMoney(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return 'Unavailable';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function getOrderStatusTone(status: string): SemanticTone {
  switch (status) {
    case 'Delivered':
    case 'Shipped':
      return 'success';
    case 'Confirmed':
    case 'Processing':
      return 'info';
    case 'Pending':
    case 'Draft':
      return 'warning';
    case 'Cancelled':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AnalyticsPage() {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<AnalyticsTab>('business');
  const [dateFrom, setDateFrom] = useState<string>(() => getIsoDaysAgo(29));
  const [dateTo, setDateTo] = useState<string>(() => getIsoDaysAgo(0));
  const [granularity, setGranularity] = useState<AnalyticsGranularity>('day');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [customerId, setCustomerId] = useState<string>('');
  const [customers, setCustomers] = useState<Customer[]>([]);

  // AI usage specific filters
  const [aiFeature, setAiFeature] = useState<string>('all');
  const [aiStatus, setAiStatus] = useState<string>('all');
  const [aiPage, setAiPage] = useState<number>(1);

  const [analytics, setAnalytics] = useState<OrganizationAnalyticsResponse | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAiLoading, setIsAiLoading] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<number>(0);

  const canExport = activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  useEffect(() => {
    if (!session?.access_token || !activeOrganization?.id) return;
    const controller = new AbortController();
    void customerService
      .listCustomers({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        archived: 'active',
        page: 1,
        pageSize: 100,
        signal: controller.signal,
      })
      .then((res) => setCustomers(res.items))
      .catch(() => {
        // Customer filter list is optional
      });
    return () => controller.abort();
  }, [activeOrganization?.id, session?.access_token]);

  const loadBusinessAnalytics = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await analyticsService.fetchAnalytics({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          filters: {
            dateFrom,
            dateTo,
            granularity,
            status: statusFilter,
            customerId,
          },
          signal,
        });
        setAnalytics(res);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load analytics.');
      } finally {
        setIsLoading(false);
      }
    },
    [activeOrganization?.id, customerId, dateFrom, dateTo, granularity, session?.access_token, statusFilter]
  );

  const loadAiUsage = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsAiLoading(true);
      setAiError(null);
      try {
        const res = await analyticsService.fetchAiUsage({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          filters: {
            dateFrom,
            dateTo,
            requestType: aiFeature,
            requestStatus: aiStatus,
            modelName: 'all',
            page: aiPage,
            pageSize: 20,
          },
          signal,
        });
        setAiUsage(res);
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setAiError(err instanceof Error ? err.message : 'Unable to load AI usage logs.');
      } finally {
        setIsAiLoading(false);
      }
    },
    [activeOrganization?.id, aiFeature, aiPage, aiStatus, dateFrom, dateTo, session?.access_token]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadBusinessAnalytics(controller.signal);
    return () => controller.abort();
  }, [loadBusinessAnalytics, refreshToken]);

  useEffect(() => {
    if (activeTab !== 'ai-usage') return;
    const controller = new AbortController();
    void loadAiUsage(controller.signal);
    return () => controller.abort();
  }, [activeTab, loadAiUsage, refreshToken]);

  const applyDatePreset = (days: number) => {
    setDateFrom(getIsoDaysAgo(days - 1));
    setDateTo(getIsoDaysAgo(0));
    setAiPage(1);
  };

  const handleExportCsv = async () => {
    if (!session?.access_token || !activeOrganization?.id || !canExport) return;
    setIsExporting(true);
    try {
      const filename =
        activeTab === 'business'
          ? await analyticsService.exportAnalyticsCsv({
              accessToken: session.access_token,
              organizationId: activeOrganization.id,
              filters: {
                dateFrom,
                dateTo,
                granularity,
                status: statusFilter,
                customerId,
              },
            })
          : await analyticsService.exportAiUsageCsv({
              accessToken: session.access_token,
              organizationId: activeOrganization.id,
              filters: {
                dateFrom,
                dateTo,
                requestType: aiFeature,
                requestStatus: aiStatus,
                modelName: 'all',
              },
            });
      showToast({
        tone: 'success',
        title: 'CSV export downloaded',
        description: `Saved ${filename} and recorded export event in audit logs.`,
      });
    } catch (err: unknown) {
      showToast({
        tone: 'error',
        title: 'Export failed',
        description: err instanceof Error ? err.message : 'Unable to export CSV.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const volumeBars = useMemo(() => {
    const raw = analytics?.orderAnalytics.volumeTrend ?? [];
    if (raw.length <= 24) return raw;
    return raw.slice(-24);
  }, [analytics?.orderAnalytics.volumeTrend]);

  const maxVolumeCount = useMemo(
    () => Math.max(1, ...volumeBars.map((b) => b.totalOrders)),
    [volumeBars]
  );

  const valueBars = useMemo(() => {
    const raw = analytics?.orderValueAnalytics.valueTrend ?? [];
    if (raw.length <= 24) return raw;
    return raw.slice(-24);
  }, [analytics?.orderValueAnalytics.valueTrend]);

  const maxValueAmount = useMemo(
    () => Math.max(1, ...valueBars.map((b) => b.primaryCurrencyValue)),
    [valueBars]
  );

  const aiLogColumns: Array<DataTableColumn<AiUsageLogRecord>> = [
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'requestType',
      header: 'Feature',
      render: (row) => (
        <div>
          <p className="text-xs font-medium text-slate-200">{row.requestType.replace(/_/g, ' ')}</p>
          <p className="font-mono text-[11px] text-slate-500">{row.modelName}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Outcome',
      render: (row) => (
        <StatusIndicator
          label={
            row.requestStatus === 'success'
              ? 'Success'
              : row.errorCode === 'AI_RATE_LIMITED'
                ? 'Rate Limited'
                : 'Error'
          }
          tone={
            row.requestStatus === 'success'
              ? 'success'
              : row.errorCode === 'AI_RATE_LIMITED'
                ? 'warning'
                : 'danger'
          }
        />
      ),
    },
    {
      key: 'tokens',
      header: 'Tokens (In / Out / Total)',
      align: 'right',
      render: (row) =>
        row.tokenCountSource === 'provider_reported' ? (
          <span className="font-mono text-xs text-slate-200 tabular-nums">
            {formatNumber(row.inputTokens ?? 0)} / {formatNumber(row.outputTokens ?? 0)} /{' '}
            <strong className="text-slate-100">{formatNumber(row.totalTokens ?? 0)}</strong>
          </span>
        ) : (
          <span className="font-mono text-xs text-slate-500">Unavailable</span>
        ),
    },
    {
      key: 'durationMs',
      header: 'Duration',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-300 tabular-nums">
          {formatDurationMs(row.durationMs)}
        </span>
      ),
    },
    {
      key: 'errorCode',
      header: 'Error / Correlation',
      render: (row) => (
        <div className="max-w-[200px] truncate font-mono text-[11px] text-slate-400">
          {row.errorCode ? (
            <span className="text-rose-300">{row.errorCode}</span>
          ) : row.correlationId ? (
            <span>{row.correlationId.slice(0, 14)}</span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </div>
      ),
    },
  ];

  const primaryCurrency = analytics?.orderValueAnalytics.primaryCurrency ?? 'USD';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Analytics & AI Telemetry"
        description="Live operational metrics across orders, committed order value, inventory movements, AI automation, and Gemini token telemetry."
        dataContextLabel={`${activeOrganization?.name ?? 'Organization'} · Live Workspace Analytics · Role: ${activeRole ?? 'Member'}`}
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

      {/* Workspace Mode Switcher + Global Filters */}
      <SurfaceCard>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              className="inline-flex items-center rounded-lg border border-slate-800 bg-[#090F1D] p-1"
              role="tablist"
              aria-label="Analytics section"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'business'}
                onClick={() => setActiveTab('business')}
                className={cn(
                  'inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                  activeTab === 'business'
                    ? 'bg-[#17233B] text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Business & Automation Analytics</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ai-usage'}
                onClick={() => setActiveTab('ai-usage')}
                className={cn(
                  'inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0',
                  activeTab === 'ai-usage'
                    ? 'bg-[#17233B] text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                )}
              >
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                <span>AI Usage & Token Monitoring</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: '7D', days: 7 },
                { label: '30D', days: 30 },
                { label: '90D', days: 90 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => applyDatePreset(preset.days)}
                  className="rounded-md border border-slate-800 bg-[#090F1D] px-2.5 py-1.5 font-mono text-xs text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100 whitespace-nowrap shrink-0"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex flex-col gap-1 text-xs text-slate-400">
              <span>From Date</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setAiPage(1);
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
                  setAiPage(1);
                }}
                className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 font-mono text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
              />
            </label>

            {activeTab === 'business' ? (
              <>
                <label className="flex flex-col gap-1 text-xs text-slate-400">
                  <span>Trend Granularity</span>
                  <select
                    value={granularity}
                    onChange={(e) => setGranularity(e.target.value as AnalyticsGranularity)}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="day">Daily</option>
                    <option value="week">Weekly</option>
                    <option value="month">Monthly</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-slate-400">
                  <span>Order Status</span>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                  >
                    {ORDER_STATUS_OPTIONS.map((status) => (
                      <option key={status} value={status}>
                        {status === 'all' ? 'All statuses' : status}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-slate-400">
                  <span>Customer Scope</span>
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="">All customers</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.company_name} ({c.customer_code})
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <>
                <label className="flex flex-col gap-1 text-xs text-slate-400">
                  <span>AI Feature</span>
                  <select
                    value={aiFeature}
                    onChange={(e) => {
                      setAiFeature(e.target.value);
                      setAiPage(1);
                    }}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                  >
                    {AI_FEATURE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-xs text-slate-400">
                  <span>Request Outcome</span>
                  <select
                    value={aiStatus}
                    onChange={(e) => {
                      setAiStatus(e.target.value);
                      setAiPage(1);
                    }}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="all">All outcomes</option>
                    <option value="success">Success</option>
                    <option value="error">Error / Rate limited</option>
                  </select>
                </label>

                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setAiFeature('all');
                      setAiStatus('all');
                      setAiPage(1);
                    }}
                    className="rounded-lg border border-slate-800 bg-[#090F1D] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
                  >
                    Reset AI Filters
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </SurfaceCard>

      {activeTab === 'business' ? (
        error ? (
          <SurfaceCard>
            <ErrorState
              title="Analytics unavailable"
              description={error}
              onRetry={() => setRefreshToken((n) => n + 1)}
            />
          </SurfaceCard>
        ) : isLoading && !analytics ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, idx) => (
                <KpiMetricCard key={idx} label="Loading" value="—" detail="" isLoading />
              ))}
            </div>
            <SurfaceCard>
              <CardSkeleton lines={6} />
            </SurfaceCard>
          </div>
        ) : analytics ? (
          <div className="space-y-6">
            {/* KPI Strip */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiMetricCard
                label="Total Orders"
                value={formatNumber(analytics.orderAnalytics.totalOrders)}
                detail={`${formatNumber(analytics.orderAnalytics.successfullyProcessedOrders)} fulfilled · ${formatNumber(analytics.orderAnalytics.pendingOrders)} active · ${formatNumber(analytics.orderAnalytics.cancelledOrders)} cancelled`}
                icon={ShoppingCart}
                accent="blue"
              />
              <KpiMetricCard
                label={
                  analytics.orderValueAnalytics.hasMixedCurrencies &&
                  !analytics.orderValueAnalytics.restricted
                    ? `Committed Order Value (${primaryCurrency})`
                    : 'Committed Order Value'
                }
                value={
                  analytics.orderValueAnalytics.restricted
                    ? 'Restricted'
                    : analytics.orderValueAnalytics.totalOrderValue !== null
                      ? formatMoney(analytics.orderValueAnalytics.totalOrderValue, primaryCurrency)
                      : '—'
                }
                detail={
                  analytics.orderValueAnalytics.restricted
                    ? 'Financial order values are visible to Owner, Admin, and Manager roles'
                    : analytics.orderValueAnalytics.averageOrderValue !== null
                      ? `Avg ${formatMoney(analytics.orderValueAnalytics.averageOrderValue, primaryCurrency)} across ${formatNumber(analytics.orderValueAnalytics.nonCancelledOrderCount)} non-cancelled orders`
                      : 'No non-cancelled orders in range'
                }
                icon={TrendingUp}
                accent={analytics.orderValueAnalytics.restricted ? 'neutral' : 'emerald'}
              />
              <KpiMetricCard
                label="Automation Execution Rate"
                value={
                  analytics.aiAutomationAnalytics.automationExecutions.successRatePercent !== null
                    ? formatPercent(
                        analytics.aiAutomationAnalytics.automationExecutions.successRatePercent
                      )
                    : '—'
                }
                detail={`${formatNumber(analytics.aiAutomationAnalytics.approvedProposals)} approved · ${formatNumber(analytics.aiAutomationAnalytics.rejectedProposals)} rejected · ${formatNumber(analytics.aiAutomationAnalytics.automationExecutions.failed + analytics.aiAutomationAnalytics.automationExecutions.blocked)} failed/blocked`}
                icon={Bot}
                accent="violet"
              />
              <KpiMetricCard
                label="Inventory Health"
                value={`${formatNumber(analytics.inventoryAnalytics.lowStockProductsCount)} low`}
                detail={`${formatNumber(analytics.inventoryAnalytics.outOfStockProductsCount)} out of stock · ${formatNumber(analytics.inventoryAnalytics.activeProductsCount)} active SKUs`}
                icon={Package}
                accent={analytics.inventoryAnalytics.outOfStockProductsCount > 0 ? 'amber' : 'neutral'}
              />
            </div>

            {/* Metric Integrity Notice */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-[#0B1221] px-4 py-3 text-xs text-slate-300">
              <span>{analytics.orderValueAnalytics.metricDefinition}</span>
              {analytics.orderValueAnalytics.hasMixedCurrencies && (
                <span className="font-mono text-amber-300">
                  Multi-currency orders detected — see currency breakdown below
                </span>
              )}
            </div>

            {/* Order Volume Trend + Order Status & Source Breakdown */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <SurfaceCard
                title="Order Volume Trend"
                subtitle={`${dateFrom} to ${dateTo} · grouped by ${granularity}`}
                className="lg:col-span-2"
              >
                {volumeBars.every((b) => b.totalOrders === 0) ? (
                  <EmptyState
                    title="No orders in selected range"
                    description="Adjust your date window, status, or customer filter to inspect order volume trends."
                  />
                ) : (
                  <>
                    <div className="mb-5 flex flex-wrap items-center gap-5 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" aria-hidden="true" />
                        <span>Shipped / Delivered</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" aria-hidden="true" />
                        <span>Active / Pending</span>
                      </span>
                      <span className="inline-flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-xs bg-rose-500/80" aria-hidden="true" />
                        <span>Cancelled</span>
                      </span>
                    </div>

                    <div className="flex items-end gap-2 h-52 border-b border-slate-800/80 pb-3 overflow-x-auto">
                      {volumeBars.map((bucket) => {
                        const heightPct = Math.round((bucket.totalOrders / maxVolumeCount) * 100);
                        const processedShare =
                          bucket.totalOrders > 0
                            ? Math.round((bucket.processedOrders / bucket.totalOrders) * 100)
                            : 0;
                        const cancelledShare =
                          bucket.totalOrders > 0
                            ? Math.round((bucket.cancelledOrders / bucket.totalOrders) * 100)
                            : 0;
                        const pendingShare = Math.max(0, 100 - processedShare - cancelledShare);

                        return (
                          <div
                            key={bucket.bucket}
                            className="flex h-full min-w-[30px] flex-1 flex-col items-center justify-end gap-1.5"
                          >
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {bucket.totalOrders}
                            </span>
                            <div className="flex h-full w-full max-w-[32px] flex-col justify-end overflow-hidden rounded-t bg-slate-900/70">
                              {bucket.totalOrders > 0 && (
                                <div
                                  className="flex w-full flex-col overflow-hidden rounded-t"
                                  style={{ height: `${Math.max(8, heightPct)}%` }}
                                  title={`${bucket.label}: ${bucket.totalOrders} orders (${bucket.processedOrders} fulfilled, ${bucket.pendingOrders} active, ${bucket.cancelledOrders} cancelled)`}
                                >
                                  {cancelledShare > 0 && (
                                    <div
                                      className="w-full bg-rose-500/80"
                                      style={{ height: `${cancelledShare}%` }}
                                    />
                                  )}
                                  {pendingShare > 0 && (
                                    <div
                                      className="w-full bg-blue-500"
                                      style={{ height: `${pendingShare}%` }}
                                    />
                                  )}
                                  {processedShare > 0 && (
                                    <div
                                      className="w-full bg-emerald-500"
                                      style={{ height: `${processedShare}%` }}
                                    />
                                  )}
                                </div>
                              )}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                              {bucket.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </SurfaceCard>

              <SurfaceCard
                title="Status & Source Mix"
                subtitle="Distribution across lifecycle states"
              >
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {analytics.orderAnalytics.ordersByStatus.map((row) => {
                      const pct =
                        analytics.orderAnalytics.totalOrders > 0
                          ? Math.round((row.count / analytics.orderAnalytics.totalOrders) * 100)
                          : 0;
                      return (
                        <div key={row.status} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <StatusIndicator
                              label={row.status}
                              tone={getOrderStatusTone(row.status)}
                              showIcon={false}
                            />
                            <span className="font-mono text-slate-300 tabular-nums">
                              {formatNumber(row.count)} · {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className="h-full rounded-full bg-blue-500/80"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="border-t border-slate-800/80 pt-3">
                    <p className="text-xs font-medium text-slate-400">Intake Channels</p>
                    <div className="mt-2 space-y-1.5">
                      {analytics.orderAnalytics.ordersBySource.length === 0 ? (
                        <p className="text-xs text-slate-500">No source records in window.</p>
                      ) : (
                        analytics.orderAnalytics.ordersBySource.map((src) => (
                          <div
                            key={src.source}
                            className="flex items-center justify-between text-xs text-slate-300"
                          >
                            <span>{src.source}</span>
                            <span className="font-mono tabular-nums">
                              {formatNumber(src.count)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </SurfaceCard>
            </div>

            {/* Committed Order Value Trend + Currency Breakdown & Top Customers */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <SurfaceCard
                title={`Committed Order Value Trend (${primaryCurrency})`}
                subtitle="Excludes cancelled orders"
                className="lg:col-span-2"
              >
                {analytics.orderValueAnalytics.restricted ? (
                  <EmptyState
                    title="Financial figures restricted for Member role"
                    description="Your role allows viewing order counts and operational status, while monetary order values are restricted to Owner, Admin, and Manager roles."
                  />
                ) : valueBars.every((b) => b.primaryCurrencyValue === 0) ? (
                  <EmptyState
                    title="No committed order value in range"
                    description="Non-cancelled orders in this date window will populate the committed value curve."
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-end gap-2 h-44 border-b border-slate-800/80 pb-3 overflow-x-auto">
                      {valueBars.map((bucket) => {
                        const pct = Math.round(
                          (bucket.primaryCurrencyValue / maxValueAmount) * 100
                        );
                        return (
                          <div
                            key={bucket.bucket}
                            className="flex h-full min-w-[32px] flex-1 flex-col items-center justify-end gap-1.5"
                          >
                            <div className="flex h-full w-full max-w-[30px] flex-col justify-end rounded-t bg-slate-900/70">
                              {bucket.primaryCurrencyValue > 0 && (
                                <div
                                  className="w-full rounded-t bg-emerald-500/85"
                                  style={{ height: `${Math.max(8, pct)}%` }}
                                  title={`${bucket.label}: ${formatMoney(bucket.primaryCurrencyValue, primaryCurrency)} (${bucket.orderCount} orders)`}
                                />
                              )}
                            </div>
                            <span className="font-mono text-[10px] text-slate-500 whitespace-nowrap">
                              {bucket.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {analytics.orderValueAnalytics.currencyBreakdown.length > 0 && (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {analytics.orderValueAnalytics.currencyBreakdown.map((cur) => (
                          <div
                            key={cur.currency}
                            className="border-t border-slate-800/80 pt-2.5 text-xs"
                          >
                            <p className="font-mono text-slate-400">
                              {cur.currency} · {formatNumber(cur.orderCount)} orders
                            </p>
                            <p className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                              {formatMoney(cur.totalValue, cur.currency)}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              Avg {formatMoney(cur.averageValue, cur.currency)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </SurfaceCard>

              <SurfaceCard
                title="Top Customers"
                subtitle={
                  analytics.orderValueAnalytics.restricted
                    ? 'Ranked by non-cancelled order count'
                    : 'Ranked by order activity & committed value'
                }
                noPadding
              >
                <DataTable
                  rows={analytics.orderValueAnalytics.topCustomers}
                  rowKey={(row) => `${row.customerId}:${row.currency}`}
                  emptyTitle="No customer order activity"
                  emptyDescription="Create or process orders to see customer rankings."
                  columns={[
                    {
                      key: 'customer',
                      header: 'Customer',
                      render: (row) => (
                        <div>
                          <p className="text-xs font-medium text-slate-100">{row.companyName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.customerCode} · {row.orderCount} orders
                          </p>
                        </div>
                      ),
                    },
                    {
                      key: 'value',
                      header: analytics.orderValueAnalytics.restricted ? 'Last Order' : 'Value',
                      align: 'right',
                      render: (row) =>
                        analytics.orderValueAnalytics.restricted ? (
                          <span className="font-mono text-xs text-slate-400 tabular-nums">
                            {row.lastOrderDate}
                          </span>
                        ) : (
                          <span className="font-mono text-xs font-medium text-emerald-300 tabular-nums">
                            {row.totalValue !== null ? formatMoney(row.totalValue, row.currency) : '—'}
                          </span>
                        ),
                    },
                  ]}
                />
              </SurfaceCard>
            </div>

            {/* Inventory Analytics + Top Ordered Products */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <SurfaceCard
                title="Inventory Position & Stock Movements"
                subtitle={`${formatNumber(analytics.inventoryAnalytics.totalOnHandUnits)} on-hand · ${formatNumber(analytics.inventoryAnalytics.totalReservedUnits)} reserved · ${formatNumber(analytics.inventoryAnalytics.movementSummary.totalTransactions)} transactions`}
              >
                <div className="grid grid-cols-2 gap-4 border-b border-slate-800/80 pb-4 sm:grid-cols-4">
                  <div>
                    <p className="text-[11px] text-slate-400">Stock In</p>
                    <p className="mt-1 font-mono text-base font-semibold text-emerald-400 tabular-nums">
                      +{formatNumber(analytics.inventoryAnalytics.movementSummary.stockInUnits)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Stock Out</p>
                    <p className="mt-1 font-mono text-base font-semibold text-blue-400 tabular-nums">
                      -{formatNumber(analytics.inventoryAnalytics.movementSummary.stockOutUnits)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Reserved</p>
                    <p className="mt-1 font-mono text-base font-semibold text-amber-400 tabular-nums">
                      {formatNumber(analytics.inventoryAnalytics.movementSummary.reservedUnits)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-400">Net Adjustments</p>
                    <p className="mt-1 font-mono text-base font-semibold text-slate-200 tabular-nums">
                      {analytics.inventoryAnalytics.movementSummary.netAdjustmentUnits >= 0 ? '+' : ''}
                      {formatNumber(analytics.inventoryAnalytics.movementSummary.netAdjustmentUnits)}
                    </p>
                  </div>
                </div>

                <div className="mt-4">
                  <p className="text-xs font-medium text-slate-300 mb-2">
                    Low-Stock & Out-of-Stock Watchlist
                  </p>
                  {analytics.inventoryAnalytics.lowStockProducts.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      All active SKUs are currently above their minimum stock threshold.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {analytics.inventoryAnalytics.lowStockProducts.slice(0, 5).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-200">{item.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {item.sku} · Min {formatNumber(item.minimumStockLevel)} {item.unit}
                            </p>
                          </div>
                          <StatusIndicator
                            label={`${formatNumber(item.availableQuantity)} avail`}
                            tone={item.availableQuantity <= 0 ? 'danger' : 'warning'}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </SurfaceCard>

              <SurfaceCard
                title="Top Ordered Products"
                subtitle="Quantity and order frequency from non-cancelled orders"
                noPadding
              >
                <DataTable
                  rows={analytics.inventoryAnalytics.topOrderedProducts}
                  rowKey={(row) => `${row.productId ?? row.sku}:${row.currency}`}
                  emptyTitle="No ordered products in range"
                  emptyDescription="Products included in non-cancelled orders appear here."
                  columns={[
                    {
                      key: 'product',
                      header: 'SKU / Product',
                      render: (row) => (
                        <div>
                          <p className="text-xs font-medium text-slate-100">{row.productName}</p>
                          <p className="font-mono text-[11px] text-slate-500">{row.sku}</p>
                        </div>
                      ),
                    },
                    {
                      key: 'qty',
                      header: 'Units',
                      align: 'right',
                      render: (row) => (
                        <span className="font-mono text-xs text-slate-200 tabular-nums">
                          {formatNumber(row.totalQuantity)}
                        </span>
                      ),
                    },
                    {
                      key: 'orders',
                      header: 'Orders',
                      align: 'right',
                      render: (row) => (
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {formatNumber(row.orderCount)}
                        </span>
                      ),
                    },
                    ...(analytics.orderValueAnalytics.restricted
                      ? []
                      : [
                          {
                            key: 'totalValue',
                            header: 'Line Value',
                            align: 'right' as const,
                            render: (row: OrganizationAnalyticsResponse['inventoryAnalytics']['topOrderedProducts'][number]) => (
                              <span className="font-mono text-xs text-emerald-300 tabular-nums">
                                {row.totalValue !== null
                                  ? formatMoney(row.totalValue, row.currency)
                                  : '—'}
                              </span>
                            ),
                          },
                        ]),
                  ]}
                />
              </SurfaceCard>
            </div>

            {/* AI Automation Funnel & Latency */}
            <SurfaceCard
              title="AI Extraction, Validation & Controlled Automation Funnel"
              subtitle="Live telemetry across Parts 6–8 pipeline stages and processing latency"
            >
              {!analytics.aiAutomationAnalytics.modulesAvailable ? (
                <EmptyState
                  title="Pipeline analytics tables pending migration"
                  description="Run database migrations 0006–0009 to enable document extraction, validation, and approval analytics."
                />
              ) : (
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                  <div className="space-y-3 border-b border-slate-800/80 pb-4 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-6">
                    <p className="text-xs font-semibold text-slate-200">
                      01. Document & Email Extraction
                    </p>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Documents processed</span>
                        <span className="font-mono text-slate-100 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.documentsProcessed)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Email orders ingested</span>
                        <span className="font-mono text-slate-100 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.emailOrdersProcessed)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Successful extractions</span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.successfulExtractions)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Failed extractions</span>
                        <span className="font-mono text-rose-400 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.failedExtractions)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3 border-b border-slate-800/80 pb-4 lg:border-b-0 lg:border-r lg:pb-0 lg:pr-6">
                    <p className="text-xs font-semibold text-slate-200">
                      02. Validation & Human Approvals
                    </p>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Validation Passed / Warnings</span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.validationOutcomes.passed)} /{' '}
                          {formatNumber(
                            analytics.aiAutomationAnalytics.validationOutcomes.passedWithWarnings
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Validation Needs Review / Failed</span>
                        <span className="font-mono text-amber-400 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.validationOutcomes.needsReview)}{' '}
                          /{' '}
                          {formatNumber(analytics.aiAutomationAnalytics.validationOutcomes.failed)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Proposals awaiting human review</span>
                        <span className="font-mono text-blue-400 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.proposalsRequiringReview)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Approved / Rejected proposals</span>
                        <span className="font-mono text-slate-100 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.approvedProposals)} /{' '}
                          {formatNumber(analytics.aiAutomationAnalytics.rejectedProposals)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <p className="text-xs font-semibold text-slate-200">
                      03. Execution & Measured Duration
                    </p>
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Automation executions</span>
                        <span className="font-mono text-slate-100 tabular-nums">
                          {formatNumber(analytics.aiAutomationAnalytics.automationExecutions.succeeded)}{' '}
                          /{' '}
                          {formatNumber(analytics.aiAutomationAnalytics.automationExecutions.total)}{' '}
                          succeeded
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Avg workflow duration</span>
                        <span className="font-mono text-slate-200 tabular-nums">
                          {formatDurationMs(
                            analytics.aiAutomationAnalytics.processingTimeStats.workflowAvgDurationMs
                          )}{' '}
                          ({analytics.aiAutomationAnalytics.processingTimeStats.workflowSampleCount})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Avg automation duration</span>
                        <span className="font-mono text-slate-200 tabular-nums">
                          {formatDurationMs(
                            analytics.aiAutomationAnalytics.processingTimeStats.automationAvgDurationMs
                          )}{' '}
                          ({analytics.aiAutomationAnalytics.processingTimeStats.automationSampleCount})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Avg AI request latency</span>
                        <span className="font-mono text-slate-200 tabular-nums">
                          {formatDurationMs(
                            analytics.aiAutomationAnalytics.processingTimeStats.aiAvgDurationMs
                          )}{' '}
                          ({analytics.aiAutomationAnalytics.processingTimeStats.aiSampleCount})
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </SurfaceCard>
          </div>
        ) : null
      ) : aiError ? (
        <SurfaceCard>
          <ErrorState
            title="AI usage monitoring unavailable"
            description={aiError}
            onRetry={() => setRefreshToken((n) => n + 1)}
          />
        </SurfaceCard>
      ) : isAiLoading && !aiUsage ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <KpiMetricCard key={idx} label="Loading" value="—" detail="" isLoading />
            ))}
          </div>
          <SurfaceCard>
            <CardSkeleton lines={6} />
          </SurfaceCard>
        </div>
      ) : aiUsage ? (
        <div className="space-y-6">
          {/* AI Usage KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiMetricCard
              label="Total AI Requests"
              value={formatNumber(aiUsage.summary.totalRequests)}
              detail={`${formatNumber(aiUsage.summary.successfulRequests)} succeeded · ${formatNumber(aiUsage.summary.failedRequests)} failed`}
              icon={Activity}
              accent="blue"
            />
            <KpiMetricCard
              label="Provider-Reported Tokens"
              value={
                aiUsage.summary.totalTokens !== null
                  ? formatNumber(aiUsage.summary.totalTokens)
                  : 'Unavailable'
              }
              detail={
                aiUsage.summary.providerReportedCount > 0
                  ? `${formatNumber(aiUsage.summary.totalInputTokens ?? 0)} in · ${formatNumber(aiUsage.summary.totalOutputTokens ?? 0)} out · ${formatNumber(aiUsage.summary.unavailableTokenCount)} unavailable`
                  : `${formatNumber(aiUsage.summary.unavailableTokenCount)} requests without provider token metadata`
              }
              icon={Cpu}
              accent="violet"
            />
            <KpiMetricCard
              label="Processing Latency"
              value={formatDurationMs(aiUsage.summary.avgDurationMs)}
              detail={
                aiUsage.summary.p95DurationMs !== null
                  ? `P95 ${formatDurationMs(aiUsage.summary.p95DurationMs)} across ${formatNumber(aiUsage.summary.durationSampleCount)} timed calls`
                  : 'Latency recorded across Gemini processing calls'
              }
              icon={Clock}
            />
            <KpiMetricCard
              label="Rate-Limit Events"
              value={formatNumber(aiUsage.summary.rateLimitedRequests)}
              detail={`${formatNumber(aiUsage.summary.errorBreakdown.length)} distinct error codes`}
              icon={aiUsage.summary.rateLimitedRequests > 0 ? ShieldAlert : AlertTriangle}
              accent={aiUsage.summary.rateLimitedRequests > 0 ? 'amber' : 'neutral'}
            />
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1221] px-4 py-3 text-xs text-slate-300">
            {aiUsage.summary.pricingNote}
          </div>

          {/* Breakdowns */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <SurfaceCard
              title="Usage by Feature"
              subtitle="Request volume, token reporting, and average duration"
              noPadding
            >
              <DataTable
                rows={aiUsage.summary.featureBreakdown}
                rowKey={(row) => row.requestType}
                emptyTitle="No AI feature activity"
                emptyDescription="Gemini AI requests executed in this date window appear here."
                columns={[
                  {
                    key: 'feature',
                    header: 'Feature',
                    render: (row) => (
                      <span className="text-xs font-medium text-slate-200">
                        {row.requestType.replace(/_/g, ' ')}
                      </span>
                    ),
                  },
                  {
                    key: 'requests',
                    header: 'Requests',
                    align: 'right',
                    render: (row) => (
                      <span className="font-mono text-xs text-slate-200 tabular-nums">
                        {formatNumber(row.successfulRequests)}/{formatNumber(row.totalRequests)} ok
                      </span>
                    ),
                  },
                  {
                    key: 'tokens',
                    header: 'Total Tokens',
                    align: 'right',
                    render: (row) =>
                      row.totalTokens !== null ? (
                        <span className="font-mono text-xs text-slate-200 tabular-nums">
                          {formatNumber(row.totalTokens)}
                        </span>
                      ) : (
                        <span className="font-mono text-xs text-slate-500">Unavailable</span>
                      ),
                  },
                  {
                    key: 'duration',
                    header: 'Avg Latency',
                    align: 'right',
                    render: (row) => (
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {formatDurationMs(row.avgDurationMs)}
                      </span>
                    ),
                  },
                ]}
              />
            </SurfaceCard>

            <SurfaceCard
              title="Models & Error Breakdown"
              subtitle="Gemini model distribution and recorded error categories"
            >
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-medium text-slate-300 mb-2">Models Invoked</p>
                  {aiUsage.summary.modelBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500">No model invocations in date range.</p>
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {aiUsage.summary.modelBreakdown.map((m) => (
                        <div
                          key={m.modelName}
                          className="flex items-center justify-between py-2 text-xs"
                        >
                          <span className="font-mono text-slate-200">{m.modelName}</span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {formatNumber(m.totalRequests)} calls ·{' '}
                            {m.totalTokens !== null
                              ? `${formatNumber(m.totalTokens)} tok`
                              : 'tokens unavailable'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-800/80 pt-3">
                  <p className="text-xs font-medium text-slate-300 mb-2">Error Categories</p>
                  {aiUsage.summary.errorBreakdown.length === 0 ? (
                    <p className="text-xs text-emerald-400">
                      Zero AI or rate-limit errors recorded in this window.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-800/70">
                      {aiUsage.summary.errorBreakdown.map((errItem) => (
                        <div
                          key={errItem.errorCode}
                          className="flex items-center justify-between py-2 text-xs"
                        >
                          <span className="font-mono text-rose-300">{errItem.errorCode}</span>
                          <span className="font-mono text-slate-200 tabular-nums">
                            {formatNumber(errItem.count)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </SurfaceCard>
          </div>

          {/* Paginated AI Request Telemetry Table */}
          <SurfaceCard
            title="AI Request Log"
            subtitle={`Showing page ${aiUsage.page} of ${aiUsage.totalPages} (${formatNumber(aiUsage.total)} matching requests)`}
            noPadding
          >
            <DataTable
              columns={aiLogColumns}
              rows={aiUsage.items}
              rowKey={(row) => row.id}
              isLoading={isAiLoading}
              emptyTitle="No AI request records match your filters"
              emptyDescription="Run extraction, validation, or operations assistant tasks to generate real Gemini telemetry."
            />
            {aiUsage.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  Page {aiUsage.page} / {aiUsage.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={aiUsage.page <= 1}
                    onClick={() => setAiPage((p) => Math.max(1, p - 1))}
                    className="rounded-md border border-slate-800 bg-[#090F1D] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={aiUsage.page >= aiUsage.totalPages}
                    onClick={() => setAiPage((p) => p + 1)}
                    className="rounded-md border border-slate-800 bg-[#090F1D] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </SurfaceCard>
        </div>
      ) : null}
    </div>
  );
}
