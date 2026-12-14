import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { orderService } from '../services/orderService';
import type { AppRouteId, Order, OrderSource, OrderStatus } from '../types';
import { formatMoney, formatShortDate } from '../utilities/businessValidation';
import { formatNumber } from '../utilities/formatters';
import { getOrderStatusTone } from '../utilities/statusTones';

interface OrdersPageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const STATUS_OPTIONS: Array<'All' | OrderStatus> = [
  'All',
  'Draft',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

const SOURCE_OPTIONS: Array<'All' | OrderSource> = [
  'All',
  'Manual',
  'Email',
  'PDF',
  'API',
];

const PAGE_SIZE = 15;

export function OrdersPage({ onNavigate }: OrdersPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();

  const [items, setItems] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [sourceFilter, setSourceFilter] = useState<'All' | OrderSource>('All');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';
  const canViewRevenue = canWrite;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadOrders = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await orderService.listOrders({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          search: debouncedSearch,
          status: statusFilter,
          source: sourceFilter,
          page,
          pageSize: PAGE_SIZE,
          signal,
        });
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load orders.');
      } finally {
        setIsLoading(false);
      }
    },
    [
      session?.access_token,
      activeOrganization?.id,
      debouncedSearch,
      statusFilter,
      sourceFilter,
      page,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadOrders(controller.signal);
    return () => controller.abort();
  }, [loadOrders]);

  const activeOnPage = items.filter((o) =>
    ['Draft', 'Pending', 'Confirmed', 'Processing', 'Shipped'].includes(o.status)
  ).length;
  const deliveredOnPage = items.filter((o) => o.status === 'Delivered').length;

  const columns: Array<DataTableColumn<Order>> = [
    {
      key: 'orderNumber',
      header: 'Order Number',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-semibold text-blue-300">{row.order_number}</p>
          <p className="text-[11px] text-slate-500">
            {row.item_count ?? 0} {row.item_count === 1 ? 'item' : 'items'}
          </p>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-100">
            {row.customer?.company_name ?? 'Customer'}
          </p>
          {row.customer?.customer_code && (
            <p className="font-mono text-[11px] text-slate-500">
              {row.customer.customer_code}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Order / Delivery Date',
      render: (row) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="text-slate-200">{formatShortDate(row.order_date)}</p>
          <p className="text-[11px] text-slate-500">
            Due: {formatShortDate(row.expected_delivery_date)}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Lifecycle Status',
      render: (row) => (
        <StatusIndicator label={row.status} tone={getOrderStatusTone(row.status)} />
      ),
    },
    {
      key: 'stockFlag',
      header: 'Stock State',
      render: (row) => {
        if (row.stock_deducted) {
          return <span className="text-xs text-emerald-400">Deducted</span>;
        }
        if (row.stock_reserved) {
          return <span className="text-xs text-amber-300">Reserved</span>;
        }
        return <span className="text-xs text-slate-500">Unreserved</span>;
      },
    },
    {
      key: 'source',
      header: 'Source',
      render: (row) => <span className="text-xs text-slate-300">{row.source}</span>,
    },
    {
      key: 'total',
      header: 'Grand Total',
      align: 'right',
      render: (row) =>
        canViewRevenue ? (
          <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
            {formatMoney(row.total_amount, row.currency)}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Restricted</span>
        ),
    },
  ];

  const hasFilters = Boolean(
    debouncedSearch || statusFilter !== 'All' || sourceFilter !== 'All'
  );

  return (
    <div className="space-y-6">
      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Order Management`}
        title="Orders"
        description="Create multi-product customer orders, validate stock reservations, and manage order lifecycle transitions."
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadOrders()}
              disabled={isLoading}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={() => onNavigate('order-new')}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Create Order</span>
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiMetricCard
          label="Matching Orders"
          value={formatNumber(total)}
          detail={statusFilter === 'All' ? 'All statuses' : `Status: ${statusFilter}`}
          icon={ShoppingCart}
          accent="blue"
          isLoading={isLoading}
        />
        <KpiMetricCard
          label="Active Pipeline (Page)"
          value={formatNumber(activeOnPage)}
          detail="Draft through Shipped"
          icon={Clock}
          accent="amber"
          isLoading={isLoading}
        />
        <KpiMetricCard
          label="Delivered (Page)"
          value={formatNumber(deliveredOnPage)}
          detail="Completed & stock deducted"
          icon={CheckCircle2}
          accent="emerald"
          isLoading={isLoading}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="inline-flex h-8 items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-medium text-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      <SurfaceCard
        title="Organization Orders"
        subtitle="Click any order row to inspect line items, customer details, stock audit trail, and status actions"
        noPadding
      >
        <div className="flex flex-col gap-3 border-b border-slate-800/80 px-5 py-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order number or customer..."
              aria-label="Search orders"
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#070B14] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as 'All' | OrderSource);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-800 bg-[#070B14] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              {SOURCE_OPTIONS.map((src) => (
                <option key={src} value={src}>
                  {src === 'All' ? 'All Sources' : src}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] p-1">
              {STATUS_OPTIONS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    statusFilter === st
                      ? 'bg-[#17233B] text-blue-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={items}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          onRowClick={(row) =>
            onNavigate('order-detail', { params: { orderId: row.id } })
          }
          emptyTitle={hasFilters ? 'No orders match your filters' : 'No orders created yet'}
          emptyDescription={
            hasFilters
              ? 'Clear search or status filters to inspect existing orders.'
              : 'Create your first purchase order with multi-product line items and stock validation.'
          }
          emptyActionLabel={!hasFilters && canWrite ? 'Create Order' : undefined}
          onEmptyAction={
            !hasFilters && canWrite ? () => onNavigate('order-new') : undefined
          }
        />

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages} · {total} orders
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
