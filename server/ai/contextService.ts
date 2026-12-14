import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingRelationError } from '../lib/businessValidation.ts';
import type { OrgRole } from '../middleware/authMiddleware.ts';
import type {
  AiOrganizationContext,
  AiOrganizationCustomerSummary,
  AiOrganizationOrderSummary,
  AiOrganizationProductSummary,
} from './types.ts';

export async function fetchAuthorizedOrganizationAiContext(params: {
  supabase: SupabaseClient;
  organizationId: string;
  role: OrgRole;
}): Promise<AiOrganizationContext> {
  const { supabase, organizationId, role } = params;
  const includeFinancialTotals = role !== 'Member';
  const contextNotes: string[] = [];

  const [orgRes, customersRes, productsRes, ordersRes] = await Promise.all([
    supabase.from('organizations').select('id, name').eq('id', organizationId).maybeSingle(),
    supabase
      .from('customers')
      .select('id, customer_code, company_name, is_archived')
      .eq('organization_id', organizationId)
      .order('company_name', { ascending: true })
      .limit(100),
    supabase
      .from('products')
      .select(
        'id, sku, name, category, unit, currency, stock_quantity, reserved_quantity, minimum_stock_level, is_active'
      )
      .eq('organization_id', organizationId)
      .order('sku', { ascending: true })
      .limit(150),
    supabase
      .from('orders')
      .select('id, order_number, order_date, status, source, customer_id, total_amount, currency')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: false })
      .limit(40),
  ]);

  const orgName = orgRes.data?.name ? String(orgRes.data.name) : 'Active Organization';

  if (customersRes.error && isMissingRelationError(customersRes.error)) {
    contextNotes.push('Customer catalog migration is pending; customer verification unavailable.');
  }
  if (productsRes.error && isMissingRelationError(productsRes.error)) {
    contextNotes.push('Product catalog migration is pending; SKU verification unavailable.');
  }
  if (ordersRes.error && isMissingRelationError(ordersRes.error)) {
    contextNotes.push('Order tables migration is pending; recent order summary unavailable.');
  }

  const customers: AiOrganizationCustomerSummary[] = (customersRes.data ?? []).map((row) => ({
    id: String(row.id),
    customer_code: String(row.customer_code),
    company_name: String(row.company_name),
    is_archived: Boolean(row.is_archived),
  }));

  const products: AiOrganizationProductSummary[] = (productsRes.data ?? []).map((row) => ({
    id: String(row.id),
    sku: String(row.sku),
    name: String(row.name),
    category: row.category ? String(row.category) : null,
    unit: String(row.unit ?? 'unit'),
    currency: String(row.currency ?? 'USD'),
    stock_quantity: Number(row.stock_quantity ?? 0),
    reserved_quantity: Number(row.reserved_quantity ?? 0),
    minimum_stock_level: Number(row.minimum_stock_level ?? 0),
    is_active: Boolean(row.is_active),
  }));

  const lowStockProducts = products.filter(
    (product) =>
      product.is_active &&
      product.stock_quantity - product.reserved_quantity <= product.minimum_stock_level
  );

  const recentOrders: AiOrganizationOrderSummary[] = (ordersRes.data ?? []).map((row) => ({
    id: String(row.id),
    order_number: String(row.order_number),
    order_date: String(row.order_date),
    status: String(row.status),
    source: String(row.source),
    customer_id: String(row.customer_id),
    total_amount: includeFinancialTotals ? Number(row.total_amount ?? 0) : null,
    currency: String(row.currency ?? 'USD'),
  }));

  if (!includeFinancialTotals) {
    contextNotes.push('Monetary order totals are masked for Member role permissions.');
  }

  return {
    organization: {
      id: organizationId,
      name: orgName,
      role,
    },
    customers,
    products,
    lowStockProducts,
    recentOrders,
    contextNotes,
  };
}
