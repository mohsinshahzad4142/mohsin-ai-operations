import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type { DashboardOrderRow } from '../../types';
import { cn, formatCurrencyCents, formatDateTime } from '../../utilities/formatters';
import { getOrderStatusTone } from '../../utilities/statusTones';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { StatusIndicator } from '../ui/StatusIndicator';
import { SurfaceCard } from '../ui/SurfaceCard';

interface RecentOrdersTableProps {
  orders: DashboardOrderRow[];
  isLoading?: boolean;
  canViewRevenueAmounts: boolean;
  onViewAllOrders?: () => void;
  onSelectOrder?: (orderId: string) => void;
  isSamplePreview?: boolean;
}

const PAGE_SIZE = 5;
const STATUS_OPTIONS: Array<'All' | DashboardOrderRow['status']> = [
  'All',
  'Draft',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
];

export function RecentOrdersTable({
  orders,
  isLoading = false,
  canViewRevenueAmounts,
  onViewAllOrders,
  onSelectOrder,
  isSamplePreview = false,
}: RecentOrdersTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | DashboardOrderRow['status']>('All');
  const [page, setPage] = useState(1);

  const filteredOrders = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return orders.filter((row) => {
      const matchesStatus = statusFilter === 'All' || row.status === statusFilter;
      const matchesQuery =
        !query ||
        row.orderNumber.toLowerCase().includes(query) ||
        row.customerName.toLowerCase().includes(query) ||
        row.source.toLowerCase().includes(query);
      return matchesStatus && matchesQuery;
    });
  }, [orders, searchQuery, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredOrders.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const columns: Array<DataTableColumn<DashboardOrderRow>> = [
    {
      key: 'orderId',
      header: 'Order ID',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-slate-100">{row.orderNumber}</span>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) => (
        <span className="text-xs font-medium text-slate-200">{row.customerName}</span>
      ),
    },
    {
      key: 'date',
      header: 'Date',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400">{formatDateTime(row.date)}</span>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (row) =>
        canViewRevenueAmounts ? (
          <span className="font-mono text-xs font-medium text-slate-100">
            {formatCurrencyCents(row.amountCents, row.currency)}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Restricted</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusIndicator label={row.status} tone={getOrderStatusTone(row.status)} />,
    },
    {
      key: 'source',
      header: 'Source',
      render: (row) => <span className="text-xs text-slate-300">{row.source}</span>,
    },
  ];

  const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter !== 'All');

  return (
    <SurfaceCard
      title="Recent Orders"
      subtitle={
        isSamplePreview
          ? 'Sample preview'
          : 'Live purchase orders for the active organization'
      }
      noPadding
      headerAction={
        onViewAllOrders && (
          <button
            type="button"
            onClick={onViewAllOrders}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
          >
            Open Orders
          </button>
        )
      }
    >
      <div className="flex flex-col gap-3 border-b border-slate-800/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search Order ID or customer..."
            aria-label="Search recent orders"
            className="h-9 w-full rounded-lg border border-slate-800 bg-[#070B14] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] p-1">
          {STATUS_OPTIONS.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => {
                setStatusFilter(status);
                setPage(1);
              }}
              className={cn(
                'rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0',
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

      <DataTable
        columns={columns}
        rows={pagedRows}
        rowKey={(row) => row.id}
        isLoading={isLoading}
        onRowClick={onSelectOrder ? (row) => onSelectOrder(row.id) : undefined}
        emptyTitle={hasActiveFilters ? 'No orders match your filters' : 'No organization orders yet'}
        emptyDescription={
          hasActiveFilters
            ? 'Clear your search query or status filter to view available records.'
            : 'Create your first purchase order in Orders to see live pipeline activity here.'
        }
        emptyActionLabel={hasActiveFilters ? 'Clear Filters' : undefined}
        onEmptyAction={
          hasActiveFilters
            ? () => {
                setSearchQuery('');
                setStatusFilter('All');
                setPage(1);
              }
            : undefined
        }
      />

      {filteredOrders.length > PAGE_SIZE && (
        <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
          <span className="font-mono tabular-nums">
            Page {safePage} of {totalPages} · {filteredOrders.length} orders
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              aria-label="Previous orders page"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              aria-label="Next orders page"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 hover:border-slate-700 disabled:opacity-40"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
