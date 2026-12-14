import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Package,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { StockAdjustmentModal } from '../components/inventory/StockAdjustmentModal';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { inventoryService } from '../services/inventoryService';
import { productService } from '../services/productService';
import type {
  AdjustInventoryInput,
  AppRouteId,
  InventoryTransaction,
  InventoryTransactionType,
  Product,
} from '../types';
import { formatDateTime, formatNumber } from '../utilities/formatters';
import { getInventoryTxTone } from '../utilities/statusTones';

interface InventoryPageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const TX_FILTER_OPTIONS: Array<'All' | InventoryTransactionType> = [
  'All',
  'Stock In',
  'Stock Out',
  'Adjustment',
  'Order Reservation',
  'Reservation Release',
];

export function InventoryPage({ onNavigate }: InventoryPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [isLoadingStock, setIsLoadingStock] = useState(true);

  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [txTypeFilter, setTxTypeFilter] = useState<'All' | InventoryTransactionType>('All');
  const [txPage, setTxPage] = useState(1);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [txTotal, setTxTotal] = useState(0);
  const [isLoadingTx, setIsLoadingTx] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [adjustModal, setAdjustModal] = useState<{
    product: Product;
    type: 'Stock In' | 'Adjustment';
  } | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  const loadStockOverview = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoadingStock(true);
      setError(null);
      try {
        const res = await productService.listProducts({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          status: 'active',
          page: 1,
          pageSize: 100,
          signal,
        });
        setProducts(res.items);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load inventory stock.');
      } finally {
        setIsLoadingStock(false);
      }
    },
    [session?.access_token, activeOrganization?.id]
  );

  const loadTransactions = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoadingTx(true);
      try {
        const res = await inventoryService.listTransactions({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          transactionType: txTypeFilter,
          page: txPage,
          pageSize: 12,
          signal,
        });
        setTransactions(res.items);
        setTxTotal(res.total);
        setTxTotalPages(res.totalPages);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load inventory transactions.');
      } finally {
        setIsLoadingTx(false);
      }
    },
    [session?.access_token, activeOrganization?.id, txTypeFilter, txPage]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadStockOverview(controller.signal);
    return () => controller.abort();
  }, [loadStockOverview]);

  useEffect(() => {
    const controller = new AbortController();
    void loadTransactions(controller.signal);
    return () => controller.abort();
  }, [loadTransactions]);

  const metrics = useMemo(() => {
    let totalOnHand = 0;
    let totalReserved = 0;
    let lowStockCount = 0;
    for (const p of products) {
      totalOnHand += p.stock_quantity;
      totalReserved += p.reserved_quantity;
      if (p.stock_quantity - p.reserved_quantity <= p.minimum_stock_level) {
        lowStockCount += 1;
      }
    }
    return {
      totalSkus: products.length,
      totalAvailable: totalOnHand - totalReserved,
      totalReserved,
      lowStockCount,
    };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const available = p.stock_quantity - p.reserved_quantity;
      if (lowStockOnly && available > p.minimum_stock_level) return false;
      if (!q) return true;
      return (
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, search, lowStockOnly]);

  const handleConfirmAdjust = async (input: AdjustInventoryInput) => {
    if (!session?.access_token || !activeOrganization?.id) return;
    setIsAdjusting(true);
    setAdjustError(null);
    try {
      await inventoryService.adjustInventory({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        input,
      });
      showToast({
        title: 'Stock movement recorded',
        description: `${input.transactionType} applied successfully.`,
        tone: 'success',
      });
      setAdjustModal(null);
      await Promise.all([loadStockOverview(), loadTransactions()]);
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Unable to apply stock change.');
    } finally {
      setIsAdjusting(false);
    }
  };

  const stockColumns: Array<DataTableColumn<Product>> = [
    {
      key: 'sku',
      header: 'SKU',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">{row.sku}</span>
      ),
    },
    {
      key: 'product',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-100">{row.name}</p>
          <p className="text-[11px] text-slate-500">{row.category}</p>
        </div>
      ),
    },
    {
      key: 'onHand',
      header: 'Physical',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-200 tabular-nums">
          {formatNumber(row.stock_quantity)} {row.unit}
        </span>
      ),
    },
    {
      key: 'reserved',
      header: 'Reserved',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-amber-300 tabular-nums">
          {formatNumber(row.reserved_quantity)}
        </span>
      ),
    },
    {
      key: 'available',
      header: 'Available',
      align: 'right',
      render: (row) => {
        const available = row.stock_quantity - row.reserved_quantity;
        const isLow = available <= row.minimum_stock_level;
        return (
          <span
            className={`font-mono text-xs font-semibold tabular-nums ${
              isLow ? 'text-amber-300' : 'text-emerald-400'
            }`}
          >
            {formatNumber(available)} {row.unit}
          </span>
        );
      },
    },
    {
      key: 'threshold',
      header: 'Alert Status',
      render: (row) => {
        const available = row.stock_quantity - row.reserved_quantity;
        if (available <= 0) {
          return <StatusIndicator label="Out of Stock" tone="danger" />;
        }
        if (available <= row.minimum_stock_level) {
          return <StatusIndicator label={`Low (Min ${row.minimum_stock_level})`} tone="warning" />;
        }
        return <StatusIndicator label="Healthy" tone="success" />;
      },
    },
    {
      key: 'actions',
      header: 'Stock Controls',
      align: 'right',
      render: (row) =>
        canWrite ? (
          <div
            className="inline-flex items-center justify-end gap-1.5"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setAdjustError(null);
                setAdjustModal({ product: row, type: 'Stock In' });
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-blue-500/35 bg-blue-600/15 px-2.5 text-[11px] font-medium text-blue-300 hover:bg-blue-600/25"
            >
              <Plus className="h-3 w-3" />
              <span>Stock In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAdjustError(null);
                setAdjustModal({ product: row, type: 'Adjustment' });
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-[11px] font-medium text-slate-300 hover:border-slate-700"
            >
              <ArrowUpDown className="h-3 w-3" />
              <span>Adjust</span>
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-500">Read-only</span>
        ),
    },
  ];

  const txColumns: Array<DataTableColumn<InventoryTransaction>> = [
    {
      key: 'time',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {formatDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: 'sku',
      header: 'SKU / Product',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-medium text-blue-300">
            {row.product?.sku ?? 'SKU'}
          </p>
          <p className="text-[11px] text-slate-400">{row.product?.name ?? 'Product'}</p>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Operation',
      render: (row) => (
        <StatusIndicator
          label={row.transaction_type}
          tone={getInventoryTxTone(row.transaction_type)}
        />
      ),
    },
    {
      key: 'qty',
      header: 'Units',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
          {formatNumber(row.quantity)}
        </span>
      ),
    },
    {
      key: 'delta',
      header: 'Stock Snapshot',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-300 tabular-nums">
          {formatNumber(row.previous_stock)} → {formatNumber(row.new_stock)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason / Order',
      render: (row) => (
        <div className="text-xs">
          <p className="text-slate-200">{row.reason}</p>
          {row.order && (
            <button
              type="button"
              onClick={() =>
                onNavigate('order-detail', { params: { orderId: row.order!.id } })
              }
              className="mt-0.5 font-mono text-[11px] text-blue-400 hover:underline"
            >
              {row.order.order_number}
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Operator',
      render: (row) => (
        <span className="text-xs text-slate-400">
          {row.actor?.full_name || row.actor?.email || 'System'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Inventory Control`}
        title="Inventory"
        description="Track real-time warehouse availability, reserved units on confirmed orders, low-stock alerts, and audit ledger movements."
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
            >
              <Package className="h-3.5 w-3.5 text-blue-400" />
              <span>Catalog</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void loadStockOverview();
                void loadTransactions();
              }}
              disabled={isLoadingStock || isLoadingTx}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingStock || isLoadingTx ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Active SKUs"
          value={formatNumber(metrics.totalSkus)}
          detail="Monitored in active catalog"
          icon={Package}
          accent="blue"
          isLoading={isLoadingStock}
        />
        <KpiMetricCard
          label="Available Units"
          value={formatNumber(metrics.totalAvailable)}
          detail="Unreserved warehouse stock"
          icon={Boxes}
          accent="emerald"
          isLoading={isLoadingStock}
        />
        <KpiMetricCard
          label="Reserved Units"
          value={formatNumber(metrics.totalReserved)}
          detail="Allocated to confirmed orders"
          icon={ArrowUpDown}
          accent="violet"
          isLoading={isLoadingStock}
        />
        <KpiMetricCard
          label="Low-Stock Alerts"
          value={formatNumber(metrics.lowStockCount)}
          detail="At or below minimum stock level"
          icon={AlertTriangle}
          accent={metrics.lowStockCount > 0 ? 'amber' : 'emerald'}
          isLoading={isLoadingStock}
        />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      <SurfaceCard
        title="Current Warehouse Stock Levels"
        subtitle="Click any SKU row to inspect product details or use Stock In / Adjust for atomic ledger updates"
        noPadding
      >
        <div className="flex flex-col gap-3 border-b border-slate-800/80 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter SKU, name, or category..."
              aria-label="Filter stock levels"
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#070B14] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly((prev) => !prev)}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
              lowStockOnly
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-slate-800 bg-[#070B14] text-slate-400 hover:text-slate-200'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            <span>Show Low Stock Only ({metrics.lowStockCount})</span>
          </button>
        </div>

        <DataTable
          columns={stockColumns}
          rows={filteredProducts}
          rowKey={(row) => row.id}
          isLoading={isLoadingStock}
          onRowClick={(row) =>
            onNavigate('product-detail', { params: { productId: row.id } })
          }
          emptyTitle="No active SKUs match your filter"
          emptyDescription="Add products in the catalog or clear active inventory filters."
          emptyActionLabel={products.length === 0 ? 'Go to Products' : undefined}
          onEmptyAction={products.length === 0 ? () => onNavigate('products') : undefined}
        />
      </SurfaceCard>

      <SurfaceCard
        title="Inventory Transaction History"
        subtitle="Every stock change, reservation, release, and order fulfillment event with operator attribution"
        noPadding
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] p-1">
            {TX_FILTER_OPTIONS.map((typeOpt) => (
              <button
                key={typeOpt}
                type="button"
                onClick={() => {
                  setTxTypeFilter(typeOpt);
                  setTxPage(1);
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  txTypeFilter === typeOpt
                    ? 'bg-[#17233B] text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {typeOpt}
              </button>
            ))}
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {formatNumber(txTotal)} movements
          </span>
        </div>

        <DataTable
          columns={txColumns}
          rows={transactions}
          rowKey={(row) => row.id}
          isLoading={isLoadingTx}
          emptyTitle="No inventory transactions recorded yet"
          emptyDescription="Stock In, Adjustments, Order Reservations, and Deliveries appear here automatically."
        />

        {txTotalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {txPage} of {txTotalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={txPage <= 1}
                onClick={() => setTxPage((p) => Math.max(1, p - 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Prev</span>
              </button>
              <button
                type="button"
                disabled={txPage >= txTotalPages}
                onClick={() => setTxPage((p) => Math.min(txTotalPages, p + 1))}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 text-xs text-slate-300 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </SurfaceCard>

      <StockAdjustmentModal
        open={Boolean(adjustModal)}
        product={adjustModal?.product ?? null}
        defaultType={adjustModal?.type ?? 'Stock In'}
        isSubmitting={isAdjusting}
        serverError={adjustError}
        onClose={() => setAdjustModal(null)}
        onSubmit={handleConfirmAdjust}
      />
    </div>
  );
}
