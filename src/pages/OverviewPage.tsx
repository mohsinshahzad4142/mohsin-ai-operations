import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock,
  Cpu,
  Package,
  Plus,
  RefreshCw,
  Shield,
  ShoppingBag,
  Users,
} from 'lucide-react';
import { AiOperationsWidget } from '../components/dashboard/AiOperationsWidget';
import { OrderActivityChart } from '../components/dashboard/OrderActivityChart';
import { RecentActivityFeed } from '../components/dashboard/RecentActivityFeed';
import { RecentOrdersTable } from '../components/dashboard/RecentOrdersTable';
import { OrganizationSwitcher } from '../components/navigation/OrganizationSwitcher';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { useOrganizationDashboard } from '../hooks/useOrganizationDashboard';
import type { AppRouteId } from '../types';
import { formatNumber, formatPercent } from '../utilities/formatters';

interface OverviewPageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

export function OverviewPage({ onNavigate }: OverviewPageProps) {
  const { user, profile, activeOrganization, activeRole } = useAuthSession();
  const { data, isLoading, error, range, setRange, refetch } = useOrganizationDashboard('7d');
  const { showToast } = useToast();

  const userName =
    profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Operator';
  const organizationName = activeOrganization?.name ?? 'Organization Workspace';
  const currentDateLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date());

  const kpis = data?.kpis ?? {
    totalOrders: 0,
    pendingOrders: 0,
    processedOrders: 0,
    totalCustomers: 0,
    totalProducts: 0,
    lowStockProducts: 0,
    aiAutomationRatePercent: null,
    hasHistoricalComparison: false,
    totalOrdersDeltaPercent: null,
    pendingOrdersDeltaPercent: null,
    processedOrdersDeltaPercent: null,
    aiRateDeltaPercent: null,
  };

  const permissions = data?.permissions ?? {
    role: activeRole ?? 'Member',
    canViewRevenueAmounts: activeRole !== 'Member',
    canViewAiOperations: activeRole !== 'Member',
    canApproveOrders: activeRole !== 'Member',
    canManageOrganization: activeRole === 'Owner' || activeRole === 'Admin',
  };

  const canCreateOrders =
    permissions.role === 'Owner' ||
    permissions.role === 'Admin' ||
    permissions.role === 'Manager';

  const handleManualRefresh = () => {
    refetch();
    showToast({
      title: 'Dashboard refreshed',
      description: `Synced latest metrics for ${organizationName}.`,
      tone: 'info',
    });
  };

  return (
    <div className="space-y-6">
      {/* Authenticated Dashboard Header */}
      <header className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span className="font-medium text-blue-300">{organizationName}</span>
            <span aria-hidden="true">·</span>
            <span>Role: {permissions.role}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={new Date().toISOString().slice(0, 10)}>{currentDateLabel}</time>
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-50 sm:text-[26px]">
            Welcome back, {userName}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Monitor order intake, customer accounts, SKU inventory levels, and operational activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="md:hidden">
            <OrganizationSwitcher onNavigate={onNavigate} />
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={isLoading}
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {canCreateOrders && (
            <button
              type="button"
              onClick={() => onNavigate('order-new')}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white transition-colors hover:bg-blue-500 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create Order</span>
            </button>
          )}
        </div>
      </header>

      {/* Error State with Retry */}
      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <div>
              <p className="font-semibold">Unable to load organization dashboard</p>
              <p className="mt-0.5 text-rose-200/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={refetch}
            className="inline-flex items-center justify-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3.5 py-2 text-xs font-medium text-rose-100 hover:bg-rose-500/30 whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Workspace Empty Dataset Context */}
      {!error && !isLoading && data && !data.dataAvailable && (
        <div className="flex items-start gap-3 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-4 py-3 text-xs text-slate-300">
          <Shield className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
          <div className="leading-relaxed">
            <span className="font-semibold text-blue-200">
              Live Organization Workspace · {organizationName}
            </span>
            <span className="mx-2 text-slate-500" aria-hidden="true">
              ·
            </span>
            <span>{data.pendingModulesNote}</span>
          </div>
        </div>
      )}

      {/* Primary KPI Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Total Orders"
          value={formatNumber(kpis.totalOrders)}
          detail={
            kpis.totalOrders === 0
              ? 'No orders recorded yet'
              : `${formatNumber(kpis.pendingOrders)} active · ${formatNumber(kpis.processedOrders)} shipped/delivered`
          }
          icon={ShoppingBag}
          accent="blue"
          isLoading={isLoading}
        />

        <KpiMetricCard
          label="Pending & Active Orders"
          value={formatNumber(kpis.pendingOrders)}
          detail={
            kpis.pendingOrders === 0
              ? 'No orders awaiting processing'
              : 'Draft, Pending, Confirmed, or Processing'
          }
          icon={Clock}
          accent="amber"
          isLoading={isLoading}
        />

        <KpiMetricCard
          label="Processed Orders"
          value={formatNumber(kpis.processedOrders)}
          detail={
            kpis.processedOrders === 0
              ? 'No shipped or delivered orders yet'
              : 'Shipped or Delivered'
          }
          icon={CheckCircle2}
          accent="emerald"
          isLoading={isLoading}
        />

        <KpiMetricCard
          label="AI Automation Rate"
          value={
            kpis.aiAutomationRatePercent !== null
              ? formatPercent(kpis.aiAutomationRatePercent)
              : '0.0%'
          }
          detail={
            kpis.aiAutomationRatePercent === null
              ? 'Updates once documents are extracted & approved'
              : 'Extracted orders executed into live B2B orders'
          }
          icon={Cpu}
          accent="violet"
          isLoading={isLoading}
        />
      </div>

      {/* Part 4 Operations Summary Strip: Customers, Products, Low Stock */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded-xl"
        >
          <KpiMetricCard
            label="Total Customers"
            value={formatNumber(kpis.totalCustomers)}
            detail="Active wholesale buyer accounts · Click to open"
            icon={Users}
            accent="blue"
            isLoading={isLoading}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded-xl"
        >
          <KpiMetricCard
            label="Active Products"
            value={formatNumber(kpis.totalProducts)}
            detail="Catalog SKUs available for orders · Click to open"
            icon={Package}
            accent="violet"
            isLoading={isLoading}
          />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 rounded-xl"
        >
          <KpiMetricCard
            label="Low Stock Alerts"
            value={formatNumber(kpis.lowStockProducts)}
            detail={
              kpis.lowStockProducts > 0
                ? 'SKUs at or below minimum stock · Inspect inventory'
                : 'All active SKUs above reorder threshold'
            }
            icon={kpis.lowStockProducts > 0 ? AlertTriangle : Boxes}
            accent={kpis.lowStockProducts > 0 ? 'amber' : 'emerald'}
            isLoading={isLoading}
          />
        </button>
      </div>

      {/* Main Analytics & AI Operations Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <OrderActivityChart
            points={data?.dailyActivity ?? []}
            range={range}
            onRangeChange={setRange}
            isLoading={isLoading}
          />
        </div>

        <AiOperationsWidget
          summary={
            data?.aiOperations ?? {
              awaitingProcessing: 0,
              processedDocuments: 0,
              itemsRequiringReview: 0,
              recentAutomationEvents: [],
            }
          }
          canViewAiOperations={permissions.canViewAiOperations}
          isLoading={isLoading}
          onOpenAiProcessing={() => onNavigate('ai-processing')}
        />
      </div>

      {/* Order Overview Table & Recent Activity Split */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <RecentOrdersTable
            orders={data?.recentOrders ?? []}
            isLoading={isLoading}
            canViewRevenueAmounts={permissions.canViewRevenueAmounts}
            onViewAllOrders={() => onNavigate('orders')}
            onSelectOrder={(orderId) =>
              onNavigate('order-detail', { params: { orderId } })
            }
          />
        </div>

        <div className="space-y-6">
          <RecentActivityFeed
            events={data?.recentActivity ?? []}
            isLoading={isLoading}
            onOpenActivityLogs={() => onNavigate('activity-logs')}
          />

          {permissions.role === 'Member' && (
            <SurfaceCard title="Role Access Scope" subtitle="Organization Member permissions">
              <p className="text-xs leading-relaxed text-slate-400">
                Your current role (<span className="font-mono text-slate-200">Member</span>) restricts
                financial totals and AI pipeline administration. Contact an organization Owner or
                Admin if you require elevated operational permissions.
              </p>
            </SurfaceCard>
          )}
        </div>
      </div>
    </div>
  );
}
