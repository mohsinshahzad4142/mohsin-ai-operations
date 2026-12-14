import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Boxes,
  Edit3,
  Package,
  Plus,
} from 'lucide-react';
import { StockAdjustmentModal } from '../components/inventory/StockAdjustmentModal';
import { ProductFormModal } from '../components/products/ProductFormModal';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton } from '../components/ui/StateViews';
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
  CreateProductInput,
  InventoryTransaction,
  ProductDetailPayload,
} from '../types';
import { formatMoney } from '../utilities/businessValidation';
import { formatDateTime, formatNumber } from '../utilities/formatters';
import { getInventoryTxTone } from '../utilities/statusTones';

interface ProductDetailPageProps {
  productId: string;
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

export function ProductDetailPage({ productId, onNavigate }: ProductDetailPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<ProductDetailPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editOpen, setEditOpen] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [stockModalType, setStockModalType] = useState<'Stock In' | 'Adjustment' | null>(null);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id || !productId) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await productService.getProductDetail({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          productId,
          signal,
        });
        setDetail(res);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load product details.');
      } finally {
        setIsLoading(false);
      }
    },
    [session?.access_token, activeOrganization?.id, productId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  const handleSaveEdit = async (input: CreateProductInput) => {
    if (!session?.access_token || !activeOrganization?.id || !detail) return;
    setIsSavingEdit(true);
    setEditError(null);
    try {
      await productService.updateProduct({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        productId: detail.product.id,
        input: {
          sku: input.sku,
          name: input.name,
          description: input.description,
          category: input.category,
          unit: input.unit,
          purchasePrice: input.purchasePrice,
          sellingPrice: input.sellingPrice,
          currency: input.currency,
          minimumStockLevel: input.minimumStockLevel,
          isActive: input.isActive,
        },
      });
      showToast({
        title: 'Product updated',
        description: `${input.sku} catalog details saved.`,
        tone: 'success',
      });
      setEditOpen(false);
      await loadDetail();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update product.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleAdjustStock = async (input: AdjustInventoryInput) => {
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
        title: 'Inventory updated',
        description: `${input.transactionType} recorded cleanly in ledger.`,
        tone: 'success',
      });
      setStockModalType(null);
      await loadDetail();
    } catch (err) {
      setAdjustError(err instanceof Error ? err.message : 'Failed to adjust inventory.');
    } finally {
      setIsAdjusting(false);
    }
  };

  const txColumns: Array<DataTableColumn<InventoryTransaction>> = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400 tabular-nums">
          {formatDateTime(row.created_at)}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (row) => (
        <StatusIndicator
          label={row.transaction_type}
          tone={getInventoryTxTone(row.transaction_type)}
        />
      ),
    },
    {
      key: 'qty',
      header: 'Qty',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
          {formatNumber(row.quantity)}
        </span>
      ),
    },
    {
      key: 'beforeAfter',
      header: 'Before → After',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-300 tabular-nums">
          {formatNumber(row.previous_stock)} → {formatNumber(row.new_stock)}
        </span>
      ),
    },
    {
      key: 'reason',
      header: 'Reason / Reference',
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
              Order {row.order.order_number}
            </button>
          )}
        </div>
      ),
    },
    {
      key: 'actor',
      header: 'Performed By',
      render: (row) => (
        <span className="text-xs text-slate-400">
          {row.actor?.full_name || row.actor?.email || 'System'}
        </span>
      ),
    },
  ];

  if (isLoading) {
    return (
      <SurfaceCard title="Loading Product">
        <CardSkeleton lines={5} />
      </SurfaceCard>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="inline-flex items-center gap-2 text-xs font-medium text-blue-400 hover:text-blue-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Products</span>
        </button>
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 text-sm text-rose-200"
        >
          {error ?? 'Product not found.'}
        </div>
      </div>
    );
  }

  const { product, transactions } = detail;
  const availableStock = product.stock_quantity - product.reserved_quantity;
  const isLowStock = product.is_active && availableStock <= product.minimum_stock_level;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onNavigate('products')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Products</span>
        </button>
      </div>

      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · SKU ${product.sku}`}
        title={product.name}
        description={product.description || `${product.category} · Sold per ${product.unit}`}
        actions={
          canWrite && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit SKU</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdjustError(null);
                  setStockModalType('Adjustment');
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
              >
                <ArrowUpDown className="h-3.5 w-3.5" />
                <span>Adjust Stock</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAdjustError(null);
                  setStockModalType('Stock In');
                }}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Plus className="h-4 w-4" />
                <span>Stock In</span>
              </button>
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Available to Promise"
          value={`${formatNumber(availableStock)} ${product.unit}`}
          detail={`Reorder threshold: ${formatNumber(product.minimum_stock_level)}`}
          icon={isLowStock ? AlertTriangle : Boxes}
          accent={isLowStock ? 'amber' : 'emerald'}
        />
        <KpiMetricCard
          label="Physical On Hand"
          value={`${formatNumber(product.stock_quantity)} ${product.unit}`}
          detail="Total warehouse count"
          icon={Package}
          accent="blue"
        />
        <KpiMetricCard
          label="Reserved for Orders"
          value={`${formatNumber(product.reserved_quantity)} ${product.unit}`}
          detail="Committed to confirmed orders"
          icon={ArrowUpDown}
          accent="violet"
        />
        <KpiMetricCard
          label="Selling Price"
          value={formatMoney(product.selling_price, product.currency)}
          detail={`Purchase cost: ${formatMoney(product.purchase_price, product.currency)}`}
          icon={Package}
          accent="neutral"
        />
      </div>

      <SurfaceCard
        title="Product Stock Movement History"
        subtitle="Immutable audit ledger of receipts, reservations, deductions, and adjustments"
        noPadding
      >
        <DataTable
          columns={txColumns}
          rows={transactions}
          rowKey={(row) => row.id}
          emptyTitle="No inventory movements recorded"
          emptyDescription="Use Stock In or Adjust Stock above to log inventory changes for this SKU."
        />
      </SurfaceCard>

      <ProductFormModal
        open={editOpen}
        product={product}
        isSubmitting={isSavingEdit}
        serverError={editError}
        onClose={() => setEditOpen(false)}
        onSubmit={handleSaveEdit}
      />

      <StockAdjustmentModal
        open={Boolean(stockModalType)}
        product={product}
        defaultType={stockModalType ?? 'Stock In'}
        isSubmitting={isAdjusting}
        serverError={adjustError}
        onClose={() => setStockModalType(null)}
        onSubmit={handleAdjustStock}
      />
    </div>
  );
}
