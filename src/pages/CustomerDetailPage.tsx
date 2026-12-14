import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Building2,
  Edit3,
  Mail,
  MapPin,
  Phone,
  Plus,
  ShoppingBag,
} from 'lucide-react';
import { CustomerFormModal } from '../components/customers/CustomerFormModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton } from '../components/ui/StateViews';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { customerService } from '../services/customerService';
import type {
  AppRouteId,
  CreateCustomerInput,
  CustomerDetailPayload,
  Order,
} from '../types';
import { formatMoney, formatShortDate } from '../utilities/businessValidation';
import { formatNumber } from '../utilities/formatters';
import { getOrderStatusTone } from '../utilities/statusTones';

interface CustomerDetailPageProps {
  customerId: string;
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

export function CustomerDetailPage({ customerId, onNavigate }: CustomerDetailPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [detail, setDetail] = useState<CustomerDetailPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id || !customerId) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await customerService.getCustomerDetail({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          customerId,
          signal,
        });
        setDetail(res);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Failed to load customer details.');
      } finally {
        setIsLoading(false);
      }
    },
    [session?.access_token, activeOrganization?.id, customerId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  const handleUpdate = async (input: CreateCustomerInput) => {
    if (!session?.access_token || !activeOrganization?.id || !detail) return;
    setIsSaving(true);
    setFormError(null);
    try {
      await customerService.updateCustomer({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        customerId: detail.customer.id,
        input,
      });
      showToast({
        title: 'Customer updated',
        description: `${input.companyName} details saved.`,
        tone: 'success',
      });
      setEditOpen(false);
      await loadDetail();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to update customer.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!session?.access_token || !activeOrganization?.id || !detail) return;
    setIsArchiving(true);
    try {
      const nextArchived = !detail.customer.is_archived;
      await customerService.updateCustomer({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        customerId: detail.customer.id,
        input: { isArchived: nextArchived },
      });
      showToast({
        title: nextArchived ? 'Customer archived' : 'Customer restored',
        description: `${detail.customer.company_name} status updated.`,
        tone: 'info',
      });
      setArchiveConfirmOpen(false);
      await loadDetail();
    } catch (err) {
      showToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to change archive status.',
        tone: 'error',
      });
    } finally {
      setIsArchiving(false);
    }
  };

  const orderColumns: Array<DataTableColumn<Order>> = [
    {
      key: 'orderNumber',
      header: 'Order Number',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">{row.order_number}</span>
      ),
    },
    {
      key: 'date',
      header: 'Order Date',
      render: (row) => (
        <span className="font-mono text-xs text-slate-300 tabular-nums">
          {formatShortDate(row.order_date)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusIndicator label={row.status} tone={getOrderStatusTone(row.status)} />
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (row) => <span className="text-xs text-slate-400">{row.source}</span>,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
          {formatMoney(row.total_amount, row.currency)}
        </span>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div className="space-y-6">
        <SurfaceCard title="Loading Customer Profile">
          <CardSkeleton lines={5} />
        </SurfaceCard>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="inline-flex items-center gap-2 text-xs font-medium text-blue-400 hover:text-blue-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Customers</span>
        </button>
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 text-sm text-rose-200"
        >
          {error ?? 'Customer not found.'}
        </div>
      </div>
    );
  }

  const { customer, summary, orders } = detail;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onNavigate('customers')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>All Customers</span>
        </button>
      </div>

      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Customer ${customer.customer_code}`}
        title={customer.company_name}
        description={
          customer.is_archived
            ? 'Archived buyer account (read-only historical orders preserved).'
            : 'Active B2B buyer account and order history.'
        }
        actions={
          canWrite && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>Edit Details</span>
              </button>
              <button
                type="button"
                onClick={() => setArchiveConfirmOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-700"
              >
                <Archive className="h-3.5 w-3.5" />
                <span>{customer.is_archived ? 'Restore Account' : 'Archive'}</span>
              </button>
              {!customer.is_archived && (
                <button
                  type="button"
                  onClick={() => onNavigate('order-new')}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  <span>New Order</span>
                </button>
              )}
            </div>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiMetricCard
          label="Total Orders"
          value={formatNumber(summary.totalOrders)}
          detail={`${summary.deliveredOrders} delivered`}
          icon={ShoppingBag}
          accent="blue"
        />
        <KpiMetricCard
          label="Active Pipeline"
          value={formatNumber(summary.activeOrders)}
          detail="Draft through Shipped"
          icon={Building2}
          accent="violet"
        />
        <KpiMetricCard
          label="Lifetime Order Value"
          value={formatMoney(summary.totalSpent, summary.currency)}
          detail="Excludes cancelled orders"
          icon={ShoppingBag}
          accent="emerald"
        />
        <KpiMetricCard
          label="Account Status"
          value={customer.is_archived ? 'Archived' : 'Active'}
          detail={`Code: ${customer.customer_code}`}
          icon={Archive}
          accent="neutral"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SurfaceCard title="Account & Contact Information" subtitle="Verified buyer metadata">
          <dl className="space-y-4 text-xs">
            <div>
              <dt className="text-slate-500">Customer Code</dt>
              <dd className="mt-1 font-mono font-semibold text-blue-300">
                {customer.customer_code}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Primary Contact</dt>
              <dd className="mt-1 text-slate-200">{customer.contact_name || '—'}</dd>
            </div>
            <div className="flex items-start gap-2">
              <Mail className="mt-0.5 h-3.5 w-3.5 text-slate-500 shrink-0" />
              <div>
                <dt className="text-slate-500">Email</dt>
                <dd className="mt-0.5 text-slate-200">{customer.email || '—'}</dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Phone className="mt-0.5 h-3.5 w-3.5 text-slate-500 shrink-0" />
              <div>
                <dt className="text-slate-500">Phone</dt>
                <dd className="mt-0.5 text-slate-200">{customer.phone || '—'}</dd>
              </div>
            </div>
            <div>
              <dt className="text-slate-500">Tax / VAT Number</dt>
              <dd className="mt-1 font-mono text-slate-200">{customer.tax_number || '—'}</dd>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 text-slate-500 shrink-0" />
              <div>
                <dt className="text-slate-500">Billing Address</dt>
                <dd className="mt-0.5 whitespace-pre-line text-slate-300">
                  {customer.billing_address || '—'}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 text-slate-500 shrink-0" />
              <div>
                <dt className="text-slate-500">Shipping Address</dt>
                <dd className="mt-0.5 whitespace-pre-line text-slate-300">
                  {customer.shipping_address || '—'}
                </dd>
              </div>
            </div>
            {customer.notes && (
              <div className="border-t border-slate-800/80 pt-3">
                <dt className="text-slate-500">Account Notes</dt>
                <dd className="mt-1 whitespace-pre-line text-slate-300">{customer.notes}</dd>
              </div>
            )}
          </dl>
        </SurfaceCard>

        <div className="lg:col-span-2">
          <SurfaceCard
            title="Customer Order History"
            subtitle="Click any order to open line items and fulfillment lifecycle"
            noPadding
          >
            <DataTable
              columns={orderColumns}
              rows={orders}
              rowKey={(row) => row.id}
              onRowClick={(row) =>
                onNavigate('order-detail', { params: { orderId: row.id } })
              }
              emptyTitle="No orders placed yet"
              emptyDescription="Orders created for this customer will appear here."
              emptyActionLabel={!customer.is_archived && canWrite ? 'Create Order' : undefined}
              onEmptyAction={
                !customer.is_archived && canWrite ? () => onNavigate('order-new') : undefined
              }
            />
          </SurfaceCard>
        </div>
      </div>

      <CustomerFormModal
        open={editOpen}
        customer={customer}
        isSubmitting={isSaving}
        serverError={formError}
        onClose={() => setEditOpen(false)}
        onSubmit={handleUpdate}
      />

      <ConfirmDialog
        open={archiveConfirmOpen}
        title={customer.is_archived ? 'Restore Customer' : 'Archive Customer'}
        description={
          customer.is_archived
            ? `Restore ${customer.company_name} to active buyer selection?`
            : `Archive ${customer.company_name}? All existing order history will remain accessible.`
        }
        confirmLabel={customer.is_archived ? 'Restore Customer' : 'Archive Customer'}
        tone={customer.is_archived ? 'primary' : 'warning'}
        isSubmitting={isArchiving}
        onConfirm={() => void handleToggleArchive()}
        onCancel={() => setArchiveConfirmOpen(false)}
      />
    </div>
  );
}
