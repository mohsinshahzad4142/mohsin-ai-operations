import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import { CustomerFormModal } from '../components/customers/CustomerFormModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { KpiMetricCard } from '../components/ui/KpiMetricCard';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { customerService } from '../services/customerService';
import type { AppRouteId, CreateCustomerInput, Customer } from '../types';
import { formatNumber } from '../utilities/formatters';

interface CustomersPageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

const PAGE_SIZE = 15;

export function CustomersPage({ onNavigate }: CustomersPageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [items, setItems] = useState<Customer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [archivedFilter, setArchivedFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmTarget, setConfirmTarget] = useState<{
    customer: Customer;
    mode: 'archive' | 'restore' | 'delete';
  } | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';
  const canDelete = activeRole === 'Owner' || activeRole === 'Admin';

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadCustomers = useCallback(
    async (signal?: AbortSignal) => {
      if (!session?.access_token || !activeOrganization?.id) return;
      setIsLoading(true);
      setError(null);
      try {
        const res = await customerService.listCustomers({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          search: debouncedSearch,
          archived: archivedFilter,
          page,
          pageSize: PAGE_SIZE,
          signal,
        });
        setItems(res.items);
        setTotal(res.total);
        setTotalPages(res.totalPages);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load customers.');
      } finally {
        setIsLoading(false);
      }
    },
    [session?.access_token, activeOrganization?.id, debouncedSearch, archivedFilter, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadCustomers(controller.signal);
    return () => controller.abort();
  }, [loadCustomers]);

  const handleOpenCreate = () => {
    setEditingCustomer(null);
    setFormError(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveCustomer = async (input: CreateCustomerInput) => {
    if (!session?.access_token || !activeOrganization?.id) return;
    setIsSaving(true);
    setFormError(null);
    try {
      if (editingCustomer) {
        await customerService.updateCustomer({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          customerId: editingCustomer.id,
          input,
        });
        showToast({
          title: 'Customer updated',
          description: `${input.companyName} (${input.customerCode}) saved.`,
          tone: 'success',
        });
      } else {
        await customerService.createCustomer({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          input,
        });
        showToast({
          title: 'Customer created',
          description: `${input.companyName} (${input.customerCode}) added to directory.`,
          tone: 'success',
        });
      }
      setModalOpen(false);
      await loadCustomers();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save customer.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmTarget || !session?.access_token || !activeOrganization?.id) return;
    setIsConfirming(true);
    try {
      if (confirmTarget.mode === 'archive') {
        await customerService.updateCustomer({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          customerId: confirmTarget.customer.id,
          input: { isArchived: true },
        });
        showToast({
          title: 'Customer archived',
          description: `${confirmTarget.customer.company_name} has been archived.`,
          tone: 'info',
        });
      } else if (confirmTarget.mode === 'restore') {
        await customerService.updateCustomer({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          customerId: confirmTarget.customer.id,
          input: { isArchived: false },
        });
        showToast({
          title: 'Customer restored',
          description: `${confirmTarget.customer.company_name} is active again.`,
          tone: 'success',
        });
      } else {
        const res = await customerService.deleteOrArchiveCustomer({
          accessToken: session.access_token,
          organizationId: activeOrganization.id,
          customerId: confirmTarget.customer.id,
        });
        if (res.deleted) {
          showToast({
            title: 'Customer deleted',
            description: `${confirmTarget.customer.company_name} permanently removed.`,
            tone: 'success',
          });
        }
      }
      setConfirmTarget(null);
      await loadCustomers();
    } catch (err) {
      showToast({
        title: 'Action blocked',
        description: err instanceof Error ? err.message : 'Unable to complete customer action.',
        tone: 'error',
      });
    } finally {
      setIsConfirming(false);
    }
  };

  const columns: Array<DataTableColumn<Customer>> = [
    {
      key: 'code',
      header: 'Customer Code',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">{row.customer_code}</span>
      ),
    },
    {
      key: 'company',
      header: 'Company',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-100">{row.company_name}</p>
          {row.tax_number && (
            <p className="font-mono text-[11px] text-slate-500">Tax ID: {row.tax_number}</p>
          )}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Primary Contact',
      render: (row) => (
        <div className="text-xs">
          <p className="text-slate-200">{row.contact_name || '—'}</p>
          <p className="text-[11px] text-slate-400">{row.email || row.phone || 'No email/phone'}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusIndicator
          label={row.is_archived ? 'Archived' : 'Active'}
          tone={row.is_archived ? 'neutral' : 'success'}
        />
      ),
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
                title="Edit customer"
                aria-label={`Edit ${row.company_name}`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setConfirmTarget({
                    customer: row,
                    mode: row.is_archived ? 'restore' : 'archive',
                  })
                }
                title={row.is_archived ? 'Restore customer' : 'Archive customer'}
                aria-label={
                  row.is_archived ? `Restore ${row.company_name}` : `Archive ${row.company_name}`
                }
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-amber-300"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirmTarget({ customer: row, mode: 'delete' })}
              title="Delete customer"
              aria-label={`Delete ${row.company_name}`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · Customer Directory`}
        title="Customers"
        description="Manage B2B buyer accounts, contact records, billing and shipping addresses, and tax IDs."
        actions={
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadCustomers()}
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
                <span>Add Customer</span>
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiMetricCard
          label="Matching Customers"
          value={formatNumber(total)}
          detail={`Filtered view (${archivedFilter})`}
          icon={Users}
          accent="blue"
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
            onClick={() => void loadCustomers()}
            className="inline-flex h-8 items-center rounded-lg border border-rose-400/40 bg-rose-500/20 px-3 text-xs font-medium text-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      <SurfaceCard
        title="Customer Accounts"
        subtitle="Click any customer row to inspect contact details and order history"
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
              placeholder="Search code, company, contact, or email..."
              aria-label="Search customers"
              className="h-9 w-full rounded-lg border border-slate-800 bg-[#070B14] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#070B14] p-1">
            {(['active', 'archived', 'all'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setArchivedFilter(status);
                  setPage(1);
                }}
                className={`rounded-md px-3 py-1 text-[11px] font-medium capitalize transition-colors ${
                  archivedFilter === status
                    ? 'bg-[#17233B] text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        <DataTable
          columns={columns}
          rows={items}
          rowKey={(row) => row.id}
          isLoading={isLoading}
          onRowClick={(row) =>
            onNavigate('customer-detail', { params: { customerId: row.id } })
          }
          emptyTitle={
            debouncedSearch || archivedFilter !== 'active'
              ? 'No matching customers'
              : 'No customers added yet'
          }
          emptyDescription={
            debouncedSearch
              ? 'Try clearing or adjusting your search query.'
              : 'Create your first wholesale buyer account to begin recording orders.'
          }
          emptyActionLabel={!debouncedSearch && canWrite ? 'Add Customer' : undefined}
          onEmptyAction={!debouncedSearch && canWrite ? handleOpenCreate : undefined}
        />

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-800/80 px-5 py-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Page {page} of {totalPages} · {total} customers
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

      <CustomerFormModal
        open={modalOpen}
        customer={editingCustomer}
        isSubmitting={isSaving}
        serverError={formError}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSaveCustomer}
      />

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title={
          confirmTarget?.mode === 'delete'
            ? 'Permanently Delete Customer'
            : confirmTarget?.mode === 'archive'
              ? 'Archive Customer'
              : 'Restore Customer'
        }
        description={
          confirmTarget?.mode === 'delete'
            ? `Delete ${confirmTarget.customer.company_name}? Deletion is blocked automatically if this customer has linked orders.`
            : confirmTarget?.mode === 'archive'
              ? `Archive ${confirmTarget?.customer.company_name}? Historical orders stay intact, and the customer will be hidden from new order selection.`
              : `Restore ${confirmTarget?.customer.company_name} to active buyer lists?`
        }
        confirmLabel={
          confirmTarget?.mode === 'delete'
            ? 'Delete Customer'
            : confirmTarget?.mode === 'archive'
              ? 'Archive Customer'
              : 'Restore Customer'
        }
        tone={confirmTarget?.mode === 'restore' ? 'primary' : confirmTarget?.mode === 'archive' ? 'warning' : 'danger'}
        isSubmitting={isConfirming}
        onConfirm={() => void handleConfirmAction()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
