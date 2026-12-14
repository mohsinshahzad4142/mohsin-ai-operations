import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Package,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { ProductFormModal } from '../components/products/ProductFormModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { productService } from '../services/productService';
import type { AppRouteId, CreateProductInput, Product } from '../types';
import { formatMoney } from '../utilities/businessValidation';
import { formatNumber } from '../utilities/formatters';

interface ProductsPageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const PAGE_SIZE = 15;

export function ProductsPage({ onNavigate }: ProductsPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [items, setItems] = useState<Product[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'active' | 'inactive' | 'all'>('active');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [archiveTarget, setArchiveTarget] = useState<Product | null>(null);
  const [isTogglingArchive, setIsTogglingArchive] = useState(false);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadProducts = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await productService.listProducts({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          search: debouncedSearch,
          category: categoryFilter,
          status: statusFilter,
          lowStockOnly,
          page,
          pageSize: PAGE_SIZE,
          signal,
        });
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load product catalog.');
      } finally {
        setIsLoading(false);
      }
    },
    [
      session?.access_token,
      activeOrganization?.id,
      debouncedSearch,
      categoryFilter,
      statusFilter,
      lowStockOnly,
      page,
    ]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProducts(controller.signal);
    return () => controller.abort();
  }, [loadProducts]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of items) {
      if (p.category) set.add(p.category);
    }
    if (categoryFilter !== 'All') set.add(categoryFilter);
    return Array.from(set);
  }, [items, categoryFilter]);

  const lowStockInView = useMemo(
    () =>
      items.filter(
        (p) => p.is_active && p.stock_quantity - p.reserved_quantity <= p.minimum_stock_level
      ).length,
    [items]
  );

  const handleOpenCreate = () => {
    setEditingProduct(null);
    setFormError(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (product: Product) => {
    setEditingProduct(product);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveProduct = async (input: CreateProductInput) => {
    if (!session?.access_token || !activeOrganization?.id) return;
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingProduct) {
        await productService.updateProduct({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          productId: editingProduct.id,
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
          description: `${input.name} (${input.sku}) saved.`,
          tone: 'success',
        });
      } else {
        const res = await productService.createProduct({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          input,
        });
        showToast({
          title: 'Product added',
          description: res.warning ?? `${input.name} (${input.sku}) added to catalog.`,
          tone: res.warning ? 'info' : 'success',
        });
      }
      setModalOpen(false);
      await loadProducts();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!archiveTarget || !session?.access_token || !activeOrganization?.id) return;
    setIsTogglingArchive(true);
    try {
      const nextActive = !archiveTarget.is_active;
      await productService.updateProduct({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        productId: archiveTarget.id,
        input: { isActive: nextActive },
      });
      showToast({
        title: nextActive ? 'Product reactivated' : 'Product archived',
        description: `${archiveTarget.sku} is now ${nextActive ? 'active' : 'inactive'}.`,
        tone: nextActive ? 'success' : 'info',
      });
      setArchiveTarget(null);
      await loadProducts();
    } catch (err) {
      showToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update product status.',
        tone: 'error',
      });
    } finally {
      setIsTogglingArchive(false);
    }
  };

  const columns: Array<DataTableColumn<Product>> = [
    {
      key: 'sku',
      header: 'SKU',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">{row.sku}</span>
      ),
    },
    {
      key: 'name',
      header: 'Product',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-100">{row.name}</p>
          <p className="text-[11px] text-slate-500">
            {row.category} · per {row.unit}
          </p>
        </div>
      ),
    },
    {
      key: 'pricing',
      header: 'Selling / Cost',
      align: 'right',
      render: (row) => (
        <div className="font-mono text-xs tabular-nums">
          <p className="font-semibold text-slate-100">
            {formatMoney(row.selling_price, row.currency)}
          </p>
          <p className="text-[11px] text-slate-500">
            Cost: {formatMoney(row.purchase_price, row.currency)}
          </p>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Available / Physical',
      align: 'right',
      render: (row) => {
        const available = row.stock_quantity - row.reserved_quantity;
        const isLow = row.is_active && available <= row.minimum_stock_level;
        return (
          <div className="font-mono text-xs tabular-nums">
            <p className={isLow ? 'font-semibold text-amber-300' : 'font-semibold text-slate-100'}>
              {formatNumber(available)} avail
            </p>
            <p className="text-[11px] text-slate-500">
              {formatNumber(row.stock_quantity)} on hand · {formatNumber(row.reserved_quantity)} rsv
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Catalog Status',
      render: (row) => {
        const available = row.stock_quantity - row.reserved_quantity;
        if (!row.is_active) {
          return <StatusIndicator label="Inactive" tone="neutral" />;
        }
        if (available <= row.minimum_stock_level) {
          return <StatusIndicator label="Low Stock" tone="warning" />;
        }
        return <StatusIndicator label="Active" tone="success" />;
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (row) => (
        <div
          className="inline-flex items-center justify-end gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => handleOpenEdit(row)}
                title="Edit product"
                aria-label={`Edit ${row.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setArchiveTarget(row)}
                title={row.is_active ? 'Deactivate SKU' : 'Reactivate SKU'}
                aria-label={row.is_active ? `Archive ${row.name}` : `Activate ${row.name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-amber-300"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Product Catalog`}
        title="Products"
        description="Maintain organization SKUs, cost and selling pricing, reorder levels, and catalog availability."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
            >
              <Boxes className="h-3.5 w-3.5 text-blue-400" />
              <span>Manage Stock</span>
            </button>
            <button
              type="button"
              onClick={() => void loadProducts()}
              disabled={isLoading}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Product</span>
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiMetricCard
          label="Matching SKUs"
          value={formatNumber(total)}
          detail={`Status filter: ${statusFilter}`}
          icon={Package}
          accent="blue"
          isLoading={isLoading}
        />
        <KpiMetricCard
          label="Low-Stock Alerts (Page)"
          value={formatNumber(lowStockInView)}
          detail="Available stock at or below minimum level"
          icon={AlertTriangle}
          accent={lowStockInView > 0 ? 'amber' : 'emerald'}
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
            onClick={() => void loadProducts()}
            className="inline-flex h-8 items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-medium text-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      <SurfaceCard
        title="SKU Catalog"
        subtitle="Click any product to view stock movements, pricing, and reservation details"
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
              placeholder="Search SKU, product name, or category..."
              aria-label="Search products"
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#070B14] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-slate-800 bg-[#070B14] px-3 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'All Categories' : cat}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setLowStockOnly((prev) => !prev);
                setPage(1);
              }}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                lowStockOnly
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-slate-800 bg-[#070B14] text-slate-400 hover:text-slate-200'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Low Stock Only</span>
            </button>

            <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#070B14] p-1">
              {(['active', 'inactive', 'all'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setStatusFilter(status);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors ${
                    statusFilter === status
                      ? 'bg-[#17233B] text-blue-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {status}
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
            onNavigate('product-detail', { params: { productId: row.id } })
          }
          emptyTitle={
            debouncedSearch || categoryFilter !== 'All' || lowStockOnly
              ? 'No matching products'
              : 'No products in catalog yet'
          }
          emptyDescription={
            debouncedSearch || categoryFilter !== 'All' || lowStockOnly
              ? 'Clear active search or category filters to view catalog items.'
              : 'Add your first product SKU to track stock and build customer orders.'
          }
          emptyActionLabel={!debouncedSearch && canWrite ? 'Add Product' : undefined}
          onEmptyAction={!debouncedSearch && canWrite ? handleOpenCreate : undefined}
        />

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages} · {total} products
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

      <ProductFormModal
        open={modalOpen}
        product={editingProduct}
        isSubmitting={isSaving}
        serverError={formError}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveProduct}
      />

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title={archiveTarget?.is_active ? 'Deactivate Product' : 'Reactivate Product'}
        description={
          archiveTarget?.is_active
            ? `Mark ${archiveTarget.name} (${archiveTarget.sku}) as inactive? Historical orders and stock logs remain preserved, and it will be hidden from new order selection.`
            : `Reactivate ${archiveTarget?.name} (${archiveTarget?.sku}) in the active catalog?`
        }
        confirmLabel={archiveTarget?.is_active ? 'Deactivate' : 'Reactivate'}
        tone={archiveTarget?.is_active ? 'warning' : 'primary'}
        isSubmitting={isTogglingArchive}
        onConfirm={() => void handleConfirmToggleActive()}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
