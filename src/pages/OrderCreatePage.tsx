import { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { OrderEditorForm } from '../components/orders/OrderEditorForm';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton, EmptyState } from '../components/ui/StateViews';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useToast } from '../components/ui/ToastProvider';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import { customerService } from '../services/customerService';
import { orderService } from '../services/orderService';
import { productService } from '../services/productService';
import type { AppRouteId, CreateOrderInput, Customer, Product } from '../types';

interface OrderCreatePageProps {
  onNavigate: (routeId: AppRouteId, options?: NavigateOptions) => void;
}

export function OrderCreatePage({ onNavigate }: OrderCreatePageProps) {
  const { session, activeOrganization, activeRole } = useAuthSession();
  const { showToast } = useToast();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoadingRefs, setIsLoadingRefs] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const canWrite =
    activeRole === 'Owner' || activeRole === 'Admin' || activeRole === 'Manager';

  useEffect(() => {
    if (!session?.access_token || !activeOrganization?.id) return;
    const controller = new AbortController();

    const fetchRefs = async () => {
      setIsLoadingRefs(true);
      setLoadError(null);
      try {
        const [custRes, prodRes] = await Promise.all([
          customerService.listCustomers({
            accessToken: session.access_token,
            organizationId: activeOrganization.id,
            archived: 'active',
            page: 1,
            pageSize: 100,
            signal: controller.signal,
          }),
          productService.listProducts({
            accessToken: session.access_token,
            organizationId: activeOrganization.id,
            status: 'active',
            page: 1,
            pageSize: 100,
            signal: controller.signal,
          }),
        ]);
        setCustomers(custRes.items);
        setProducts(prodRes.items);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setLoadError(
          err instanceof Error ? err.message : 'Unable to load customers and products.'
        );
      } finally {
        setIsLoadingRefs(false);
      }
    };

    void fetchRefs();
    return () => controller.abort();
  }, [session?.access_token, activeOrganization?.id]);

  const handleCreateOrder = async (input: CreateOrderInput) => {
    if (!session?.access_token || !activeOrganization?.id) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const created = await orderService.createOrder({
        accessToken: session.access_token,
        organizationId: activeOrganization.id,
        input,
      });
      showToast({
        title: `Order ${created.order_number} created`,
        description: `Saved in ${created.status} status.`,
        tone: 'success',
      });
      onNavigate('order-detail', { params: { orderId: created.id } });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create order.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!canWrite) {
    return (
      <SurfaceCard title="Order Creation Restricted">
        <EmptyState
          title="Insufficient permissions"
          description="Only Owners, Admins, and Managers can create or modify orders."
          actionLabel="Back to Orders"
          onAction={() => onNavigate('orders')}
        />
      </SurfaceCard>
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
          <span>Back to Orders</span>
        </button>
      </div>

      <PageHeader
        dataContextLabel={`${activeOrganization?.name ?? 'Workspace'} · New Purchase Order`}
        title="Create Order"
        description="Build a multi-product customer order with automatic subtotal, discount, and tax calculations."
      />

      {isLoadingRefs ? (
        <SurfaceCard title="Loading Catalog & Customers">
          <CardSkeleton lines={5} />
        </SurfaceCard>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 text-sm text-rose-200"
        >
          {loadError}
        </div>
      ) : customers.length === 0 || products.length === 0 ? (
        <SurfaceCard title="Prerequisites Required">
          <EmptyState
            title={
              customers.length === 0
                ? 'Add at least one active customer first'
                : 'Add at least one active product first'
            }
            description="Orders require an active customer account and at least one active SKU from your product catalog."
            actionLabel={customers.length === 0 ? 'Go to Customers' : 'Go to Products'}
            onAction={() =>
              onNavigate(customers.length === 0 ? 'customers' : 'products')
            }
          />
        </SurfaceCard>
      ) : (
        <OrderEditorForm
          mode="create"
          customers={customers}
          products={products}
          isSubmitting={isSubmitting}
          serverError={submitError}
          onCancel={() => onNavigate('orders')}
          onSubmitCreate={handleCreateOrder}
        />
      )}
    </div>
  );
}
