import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  PackageCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import { OrderEditorForm } from '../components/orders/OrderEditorForm';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton } from '../components/ui/StateViews';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { customerService } from '../services/customerService';
import { orderService } from '../services/orderService';
import { productService } from '../services/productService';
import type {
  AppRouteId,
  Customer,
  InventoryTransaction,
  OrderDetailPayload,
  OrderItem,
  OrderStatus,
  Product,
  UpdateDraftOrderInput,
} from '../types';
import {
  ALLOWED_ORDER_TRANSITIONS,
  ORDER_STATUS_SEQUENCE,
  formatMoney,
  formatShortDate,
} from '../utilities/businessValidation';
import { formatDateTime, formatNumber } from '../utilities/formatters';
import { getInventoryTxTone, getOrderStatusTone } from '../utilities/statusTones';

interface OrderDetailPageProps {
  orderId: string;
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const TRANSITION_LABELS: Partial<Record<OrderStatus, string>> = {
  Pending: 'Submit Pending Order',
  Confirmed: 'Confirm & Reserve Stock',
  Processing: 'Start Processing',
  Shipped: 'Mark Shipped',
  Delivered: 'Mark Delivered & Deduct Stock',
  Cancelled: 'Cancel Order',
};

export function OrderDetailPage({ orderId, onNavigate }: OrderDetailPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<OrderDetailPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pendingTransition, setPendingTransition] = useState<OrderStatus | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const [isEditingDraft, setIsEditingDraft] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';
  const canViewRevenue = canWrite;

  const loadOrder = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id || !orderId) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await orderService.getOrderDetail({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          orderId,
          signal,
        });
        setDetail(res);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load order details.');
      } finally {
        setIsLoading(false);
      }
    },
    [session?.access_token, activeOrganization?.id, orderId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadOrder(controller.signal);
    return () => controller.abort();
  }, [loadOrder]);

  const handleOpenDraftEdit = async () => {
    if (!session?.access_token || !activeOrganization?.id) return;
    setDraftError(null);
    try {
      const [custRes, prodRes] = await Promise.all([
        customerService.listCustomers({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          archived: 'active',
          page: 1,
          pageSize: 100,
        }),
        productService.listProducts({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          status: 'active',
          page: 1,
          pageSize: 100,
        }),
      ]);
      setCustomers(custRes.items);
      setProducts(prodRes.items);
      setIsEditingDraft(true);
    } catch (err) {
      showToast({
        title: 'Unable to open draft editor',
        description: err instanceof Error ? err.message : 'Failed to load customers or products.',
        tone: 'error',
      });
    }
  };

  const handleSaveDraft = async (input: UpdateDraftOrderInput) => {
    if (!session?.access_token || !activeOrganization?.id || !detail) return;
    setIsSavingDraft(true);
    setDraftError(null);
    try {
      await orderService.updateDraftOrder({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        orderId: detail.order.id,
        input,
      });
      showToast({
        title: 'Draft updated',
        description: `${detail.order.order_number} line items and totals saved.`,
        tone: 'success',
      });
      setIsEditingDraft(false);
      await loadOrder();
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Unable to update draft order.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleConfirmTransition = async (reason?: string) => {
    if (!pendingTransition || !session?.access_token || !activeOrganization?.id || !detail) {
      return;
    }
    setIsTransitioning(true);
    try {
      const updated = await orderService.transitionOrderStatus({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        orderId: detail.order.id,
        input: {
          targetStatus: pendingTransition,
          reason,
        },
      });
      showToast({
        title: `Order moved to ${updated.status}`,
        description:
          updated.status === 'Confirmed'
            ? 'Stock has been reserved atomically for all line items.'
            : updated.status === 'Delivered'
              ? 'Physical stock deducted and order marked Delivered.'
              : updated.status === 'Cancelled'
                ? 'Order cancelled and any active reservations released.'
                : `${updated.order_number} updated cleanly.`,
        tone: updated.status === 'Cancelled' ? 'info' : 'success',
      });
      setPendingTransition(null);
      await loadOrder();
    } catch (err) {
      showToast({
        title: 'Status transition blocked',
        description: err instanceof Error ? err.message : 'Unable to transition order status.',
        tone: 'error',
      });
    } finally {
      setIsTransitioning(false);
    }
  };

  const itemColumns: Array<DataTableColumn<OrderItem>> = [
    {
      key: 'sku',
      header: 'SKU Snapshot',
      render: (row) => (
        <button
          type="button"
          onClick={() =>
            onNavigate('product-detail', { params: { productId: row.product_id } })
          }
          className="font-mono text-xs font-medium text-blue-300 hover:underline"
        >
          {row.sku_snapshot}
        </button>
      ),
    },
    {
      key: 'name',
      header: 'Product Name',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-100">{row.product_name_snapshot}</p>
          {row.product && (
            <p className="text-[11px] text-slate-500">
              Current available: {formatNumber(row.product.stock_quantity - row.product.reserved_quantity)}{' '}
              {row.product.unit}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Quantity',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
          {formatNumber(row.quantity)}
        </span>
      ),
    },
    {
      key: 'unitPrice',
      header: 'Unit Price',
      align: 'right',
      render: (row) =>
        canViewRevenue ? (
          <span className="font-mono text-xs text-slate-300 tabular-nums">
            {formatMoney(row.unit_price, detail?.order.currency ?? 'USD')}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Restricted</span>
        ),
    },
    {
      key: 'discount',
      header: 'Discount',
      align: 'right',
      render: (row) =>
        canViewRevenue ? (
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {formatMoney(row.discount, detail?.order.currency ?? 'USD')}
          </span>
        ) : (
          <span className="text-xs text-slate-500">—</span>
        ),
    },
    {
      key: 'lineTotal',
      header: 'Line Total',
      align: 'right',
      render: (row) =>
        canViewRevenue ? (
          <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
            {formatMoney(row.line_total, detail?.order.currency ?? 'USD')}
          </span>
        ) : (
          <span className="text-xs text-slate-500">Restricted</span>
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
      header: 'SKU',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">
          {row.product?.sku ?? 'SKU'}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Movement',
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
      header: 'Reason',
      render: (row) => <span className="text-xs text-slate-300">{row.reason}</span>,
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

  if (isLoading) {
    return (
      <SurfaceCard title="Loading Order">
        <CardSkeleton lines={6} />
      </SurfaceCard>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="inline-flex items-center gap-2 text-xs font-medium text-blue-400 hover:text-blue-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Orders</span>
        </button>
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 text-sm text-rose-200"
        >
          {error ?? 'Order not found.'}
        </div>
      </div>
    );
  }

  const { order, customer, items, transactions } = detail;
  const nextTransitions = ALLOWED_ORDER_TRANSITIONS[order.status] ?? [];
  const activeStepIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status);

  if (isEditingDraft && order.status === 'Draft') {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsEditingDraft(false)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to {order.order_number}</span>
          </button>
        </div>

        <PageHeader
          dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Draft Editor`}
          title={`Edit ${order.order_number}`}
          description="Modify buyer, delivery dates, line items, discounts, and tax before submitting."
        />

        <OrderEditorForm
          mode="edit-draft"
          customers={customers}
          products={products}
          initialValues={{
            customerId: order.customer_id,
            orderDate: order.order_date,
            expectedDeliveryDate: order.expected_delivery_date ?? '',
            currency: order.currency,
            source: order.source,
            taxAmount: order.tax_amount,
            discountAmount: order.discount_amount,
            notes: order.notes ?? '',
            items: items.map((item) => ({
              productId: item.product_id,
              quantity: item.quantity,
              unitPrice: item.unit_price,
              discount: item.discount,
            })),
          }}
          isSubmitting={isSavingDraft}
          serverError={draftError}
          onCancel={() => setIsEditingDraft(false)}
          onSubmitEdit={handleSaveDraft}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onNavigate('orders')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Orders</span>
        </button>
      </div>

      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Source: ${order.source}`}
        title={order.order_number}
        description={`Order placed ${formatShortDate(order.order_date)} · Expected delivery: ${formatShortDate(order.expected_delivery_date)}`}
        actions={
          canWrite && (
            <div className="flex flex-wrap items-center gap-2.5">
              {order.status === 'Draft' && (
                <button
                  type="button"
                  onClick={() => void handleOpenDraftEdit()}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Draft</span>
                </button>
              )}

              {nextTransitions.map((target) => {
                const isCancel = target === 'Cancelled';
                return (
                  <button
                    key={target}
                    type="button"
                    onClick={() => setPendingTransition(target)}
                    className={
                      isCancel
                        ? 'inline-flex h-10 items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20'
                        : 'inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500'
                    }
                  >
                    {target === 'Confirmed' && <PackageCheck className="h-4 w-4" />}
                    {target === 'Shipped' && <Truck className="h-4 w-4" />}
                    {target === 'Delivered' && <CheckCircle2 className="h-4 w-4" />}
                    {isCancel && <XCircle className="h-4 w-4" />}
                    <span>{TRANSITION_LABELS[target] ?? target}</span>
                  </button>
                );
              })}
            </div>
          )
        }
      />

      {/* Lifecycle Progress */}
      <SurfaceCard
        title="Order Lifecycle & Stock State"
        subtitle={
          order.stock_deducted
            ? 'Physical warehouse stock has been deducted upon delivery.'
            : order.stock_reserved
              ? 'Inventory units are reserved for this order.'
              : 'Draft and Pending orders do not lock warehouse inventory.'
        }
        headerAction={
          <StatusIndicator label={order.status} tone={getOrderStatusTone(order.status)} />
        }
      >
        {order.status === 'Cancelled' ? (
          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-4 text-xs text-rose-200">
            This order has been cancelled. Any previously reserved warehouse stock was released back
            into available inventory.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {ORDER_STATUS_SEQUENCE.map((step, index) => {
              const reached = index <= activeStepIndex;
              const isCurrent = step === order.status;
              return (
                <div
                  key={step}
                  className={`rounded-lg border px-3 py-2.5 text-xs ${
                    isCurrent
                      ? 'border-blue-500/50 bg-blue-600/15 text-blue-200'
                      : reached
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-800 bg-[#070B14] text-slate-500'
                  }`}
                >
                  <p className="font-mono text-[10px]">Step {index + 1}</p>
                  <p className="mt-0.5 font-semibold">{step}</p>
                </div>
              );
            })}
          </div>
        )}
      </SurfaceCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SurfaceCard title="Customer Account" subtitle="Billing & delivery details">
          {customer ? (
            <dl className="space-y-3 text-xs">
              <div>
                <dt className="text-slate-500">Company</dt>
                <dd className="mt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate('customer-detail', { params: { customerId: customer.id } })
                    }
                    className="font-semibold text-blue-300 hover:underline"
                  >
                    {customer.company_name}
                  </button>
                </dd>
                <dd className="font-mono text-[11px] text-slate-400">
                  {customer.customer_code}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Contact</dt>
                <dd className="mt-1 text-slate-200">
                  {customer.contact_name || '—'} · {customer.email || customer.phone || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Shipping Address</dt>
                <dd className="mt-1 whitespace-pre-line text-slate-300">
                  {customer.shipping_address || customer.billing_address || '—'}
                </dd>
              </div>
              {order.notes && (
                <div className="border-t border-slate-800 pt-3">
                  <dt className="text-slate-500">Order Notes</dt>
                  <dd className="mt-1 whitespace-pre-line text-slate-300">{order.notes}</dd>
                </div>
              )}
            </dl>
          ) : (
            <p className="text-xs text-slate-400">Customer details unavailable.</p>
          )}
        </SurfaceCard>

        <div className="lg:col-span-2">
          <SurfaceCard
            title="Financial Breakdown"
            subtitle={`Currency: ${order.currency}`}
          >
            {canViewRevenue ? (
              <dl className="grid grid-cols-2 gap-4 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3.5">
                  <dt className="text-slate-400">Subtotal</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                    {formatMoney(order.subtotal, order.currency)}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3.5">
                  <dt className="text-slate-400">Order Discount</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-slate-300 tabular-nums">
                    -{formatMoney(order.discount_amount, order.currency)}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3.5">
                  <dt className="text-slate-400">Tax</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-slate-300 tabular-nums">
                    {formatMoney(order.tax_amount, order.currency)}
                  </dd>
                </div>
                <div className="rounded-lg border border-blue-500/30 bg-blue-600/10 p-3.5">
                  <dt className="text-blue-200">Grand Total</dt>
                  <dd className="mt-1 font-mono text-base font-semibold text-blue-300 tabular-nums">
                    {formatMoney(order.total_amount, order.currency)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-xs text-slate-400">
                Financial totals are hidden for Member roles in this organization.
              </p>
            )}
          </SurfaceCard>
        </div>
      </div>

      <SurfaceCard
        title="Line Items"
        subtitle="Captured SKU and product name snapshots preserved for historical accuracy"
        noPadding
      >
        <DataTable columns={itemColumns} rows={items} rowKey={(row) => row.id} />
      </SurfaceCard>

      <SurfaceCard
        title="Order Stock Movement Audit"
        subtitle="Reservations, releases, and physical deductions triggered by this order"
        noPadding
      >
        <DataTable
          columns={txColumns}
          rows={transactions}
          rowKey={(row) => row.id}
          emptyTitle="No inventory movements triggered yet"
          emptyDescription="Stock reservations are logged when an order is Confirmed, and deductions are logged on Delivery."
        />
      </SurfaceCard>

      <ConfirmDialog
        open={Boolean(pendingTransition)}
        title={`Transition Order to ${pendingTransition ?? ''}`}
        description={
          pendingTransition === 'Confirmed'
            ? `Confirming ${order.order_number} validates available warehouse inventory and reserves quantities for all line items.`
            : pendingTransition === 'Delivered'
              ? `Marking ${order.order_number} as Delivered permanently deducts physical stock and completes the order.`
              : pendingTransition === 'Cancelled'
                ? `Cancelling ${order.order_number} stops fulfillment and releases any active stock reservations.`
                : `Move ${order.order_number} from ${order.status} to ${pendingTransition ?? ''}?`
        }
        confirmLabel={
          pendingTransition
            ? TRANSITION_LABELS[pendingTransition] ?? `Move to ${pendingTransition}`
            : 'Confirm'
        }
        tone={
          pendingTransition === 'Cancelled'
            ? 'danger'
            : pendingTransition === 'Confirmed'
              ? 'warning'
              : 'primary'
        }
        reasonLabel="Audit Note"
        reasonPlaceholder="Optional context for inventory/order history..."
        isSubmitting={isTransitioning}
        onConfirm={handleConfirmTransition}
        onCancel={() => setPendingTransition(null)}
      />
    </div>
  );
}
