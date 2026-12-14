import { Router } from 'express';
import { isMissingRelationError } from '../lib/businessValidation.ts';
import {
  requireAuth,
  requireOrganizationRole,
  type OrgRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

type ActivityRange = '7d' | '14d' | '30d';

function parseRange(raw: unknown): ActivityRange {
  if (raw === '14d' || raw === '30d') {
    return raw;
  }
  return '7d';
}

function rangeDaysCount(range: ActivityRange): number {
  if (range === '14d') return 14;
  if (range === '30d') return 30;
  return 7;
}

function buildRolePermissions(role: OrgRole) {
  return {
    role,
    canViewRevenueAmounts: role === 'Owner' || role === 'Admin' || role === 'Manager',
    canViewAiOperations: role === 'Owner' || role === 'Admin' || role === 'Manager',
    canApproveOrders: role === 'Owner' || role === 'Admin' || role === 'Manager',
    canManageOrganization: role === 'Owner' || role === 'Admin',
  };
}

function formatDayLabel(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function getDateWindowIsoList(days: number): string[] {
  const result: string[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    result.push(d.toISOString().slice(0, 10));
  }
  return result;
}

export function createDashboardRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/dashboard',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const rawOrgId = req.params.organizationId;
      const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
      const range = parseRange(req.query.range);
      const permissions = buildRolePermissions(role);

      const { data: orgRecord, error: orgError } = await ctx.supabase
        .from('organizations')
        .select('id, name')
        .eq('id', organizationId)
        .maybeSingle();

      if (orgError || !orgRecord) {
        res.status(403).json({
          error: 'ORGANIZATION_ACCESS_DENIED',
          message: 'Unable to access dashboard for the selected organization.',
        });
        return;
      }

      const days = rangeDaysCount(range);
      const dateList = getDateWindowIsoList(days);
      const windowStartDate = dateList[0];

      const [
        customersCountRes,
        productsRes,
        ordersSummaryRes,
        recentOrdersRes,
        recentCustomersRes,
        recentTxRes,
        documentsRes,
        approvalsRes,
        executionsRes,
      ] = await Promise.all([
        ctx.supabase
          .from('customers')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .eq('is_archived', false),
        ctx.supabase
          .from('products')
          .select('id, stock_quantity, reserved_quantity, minimum_stock_level, is_active')
          .eq('organization_id', organizationId)
          .eq('is_active', true),
        ctx.supabase
          .from('orders')
          .select('id, status, order_date')
          .eq('organization_id', organizationId),
        ctx.supabase
          .from('orders')
          .select(
            'id, order_number, status, source, total_amount, currency, created_at, updated_at, customer:customers(company_name)'
          )
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(25),
        ctx.supabase
          .from('customers')
          .select('id, company_name, customer_code, created_at')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(5),
        ctx.supabase
          .from('inventory_transactions')
          .select(
            'id, transaction_type, quantity, reason, created_at, product:products(sku, name), actor:profiles(full_name, email)'
          )
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(6),
        ctx.supabase
          .from('documents')
          .select('id, original_filename, source_type, processing_status, created_at')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(200),
        ctx.supabase
          .from('approval_requests')
          .select('id, status, execution_state, order_reference, updated_at')
          .eq('organization_id', organizationId)
          .order('updated_at', { ascending: false })
          .limit(200),
        ctx.supabase
          .from('automation_executions')
          .select('id, status, trigger_type, completed_at, created_at')
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

      const anyMissingCoreTable = [
        customersCountRes.error,
        productsRes.error,
        ordersSummaryRes.error,
        recentOrdersRes.error,
        recentCustomersRes.error,
        recentTxRes.error,
      ].some((err) => isMissingRelationError(err));

      if (anyMissingCoreTable) {
        res.json({
          organizationId: orgRecord.id,
          range,
          dataAvailable: false,
          pendingModulesNote:
            'Run core business migrations (0004 and 0005) in Supabase to enable live Customers, Products, Inventory, and Orders metrics.',
          permissions,
          kpis: {
            totalOrders: 0,
            pendingOrders: 0,
            processedOrders: 0,
            totalCustomers: 0,
            totalProducts: 0,
            lowStockProducts: 0,
            aiAutomationRatePercent: null,
            hasHistoricalComparison: false,
            totalOrdersDeltaPercent: null,
            pendingOrdersDeltaPercent: null,
            processedOrdersDeltaPercent: null,
            aiRateDeltaPercent: null,
          },
          dailyActivity: [],
          recentOrders: [],
          aiOperations: {
            awaitingProcessing: 0,
            processedDocuments: 0,
            itemsRequiringReview: 0,
            recentAutomationEvents: [],
          },
          recentActivity: [],
        });
        return;
      }

      const activeProducts = productsRes.data ?? [];
      const totalProducts = activeProducts.length;
      const lowStockProducts = activeProducts.filter(
        (p) => Number(p.stock_quantity ?? 0) - Number(p.reserved_quantity ?? 0) <= Number(p.minimum_stock_level ?? 0)
      ).length;
      const totalCustomers = customersCountRes.count ?? 0;

      const allOrders = ordersSummaryRes.data ?? [];
      const totalOrders = allOrders.length;
      const pendingOrders = allOrders.filter((o) =>
        ['Draft', 'Pending', 'Confirmed', 'Processing'].includes(String(o.status))
      ).length;
      const processedOrders = allOrders.filter((o) =>
        ['Shipped', 'Delivered'].includes(String(o.status))
      ).length;

      // Live AI document, approval, and automation metrics (graceful if optional tables missing)
      const docsList = !documentsRes.error || !isMissingRelationError(documentsRes.error)
        ? (documentsRes.data ?? [])
        : [];
      const approvalsList = !approvalsRes.error || !isMissingRelationError(approvalsRes.error)
        ? (approvalsRes.data ?? [])
        : [];
      const executionsList = !executionsRes.error || !isMissingRelationError(executionsRes.error)
        ? (executionsRes.data ?? [])
        : [];

      const awaitingProcessing = docsList.filter((d) =>
        ['Uploaded', 'Pending', 'Processing'].includes(String(d.processing_status))
      ).length;
      const processedDocuments = docsList.filter((d) =>
        ['Extracted', 'Needs Review'].includes(String(d.processing_status))
      ).length;
      const docsNeedingReview = docsList.filter(
        (d) => String(d.processing_status) === 'Needs Review'
      ).length;
      const pendingApprovalsCount = approvalsList.filter(
        (a) => String(a.status) === 'Pending Review' || String(a.status) === 'Changes Requested'
      ).length;
      const executedOrdersCount = approvalsList.filter(
        (a) => String(a.execution_state) === 'Executed'
      ).length;
      const itemsRequiringReview = docsNeedingReview + pendingApprovalsCount;

      const aiAutomationRatePercent =
        processedDocuments > 0
          ? Math.round((executedOrdersCount / processedDocuments) * 1000) / 10
          : totalOrders > 0 && approvalsList.length > 0
            ? Math.round((executedOrdersCount / totalOrders) * 1000) / 10
            : null;

      const recentAutomationEvents: Array<{ id: string; label: string; timestamp: string }> = [];
      if (permissions.canViewAiOperations) {
        for (const exec of executionsList.slice(0, 4)) {
          recentAutomationEvents.push({
            id: `exec-${String(exec.id)}`,
            label: `${String(exec.trigger_type)} (${String(exec.status)})`,
            timestamp: String(exec.completed_at ?? exec.created_at),
          });
        }
        if (recentAutomationEvents.length < 4) {
          for (const doc of docsList.slice(0, 4 - recentAutomationEvents.length)) {
            recentAutomationEvents.push({
              id: `doc-${String(doc.id)}`,
              label: `${String(doc.source_type).toUpperCase()} extracted: ${String(doc.original_filename)} (${String(doc.processing_status)})`,
              timestamp: String(doc.created_at),
            });
          }
        }
        recentAutomationEvents.sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
      }

      const dayBuckets = new Map<string, { totalOrders: number; processedOrders: number }>();
      for (const dateIso of dateList) {
        dayBuckets.set(dateIso, { totalOrders: 0, processedOrders: 0 });
      }
      for (const row of allOrders) {
        const dateKey = String(row.order_date ?? '').slice(0, 10);
        if (dateKey >= windowStartDate && dayBuckets.has(dateKey)) {
          const bucket = dayBuckets.get(dateKey)!;
          bucket.totalOrders += 1;
          if (row.status === 'Shipped' || row.status === 'Delivered') {
            bucket.processedOrders += 1;
          }
        }
      }

      const dailyActivity =
        totalOrders > 0
          ? dateList.map((dateIso) => {
              const bucket = dayBuckets.get(dateIso) ?? { totalOrders: 0, processedOrders: 0 };
              return {
                date: dateIso,
                label: formatDayLabel(dateIso),
                totalOrders: bucket.totalOrders,
                processedOrders: bucket.processedOrders,
              };
            })
          : [];

      const recentOrders = (recentOrdersRes.data ?? []).map((row) => {
        const customerObj = Array.isArray(row.customer)
          ? row.customer[0]
          : (row.customer as { company_name?: string } | null);
        return {
          id: row.id as string,
          orderNumber: row.order_number as string,
          customerName: customerObj?.company_name ?? 'Customer',
          date: row.created_at as string,
          amountCents: permissions.canViewRevenueAmounts
            ? Math.round(Number(row.total_amount ?? 0) * 100)
            : 0,
          currency: (row.currency as string) || 'USD',
          status: row.status as string,
          source: row.source as string,
        };
      });

      const activityEvents: Array<{
        id: string;
        eventType: string;
        timestamp: string;
        description: string;
        actor?: string;
      }> = [];

      for (const order of (recentOrdersRes.data ?? []).slice(0, 6)) {
        const customerObj = Array.isArray(order.customer)
          ? order.customer[0]
          : (order.customer as { company_name?: string } | null);
        const isUpdated = order.updated_at !== order.created_at;
        activityEvents.push({
          id: `order-${order.id}`,
          eventType: isUpdated ? 'Order updated' : 'Order created',
          timestamp: (isUpdated ? order.updated_at : order.created_at) as string,
          description: `${order.order_number} for ${customerObj?.company_name ?? 'customer'} (${order.status})`,
        });
      }

      for (const customer of recentCustomersRes.data ?? []) {
        activityEvents.push({
          id: `customer-${customer.id}`,
          eventType: 'Customer added',
          timestamp: customer.created_at as string,
          description: `${customer.company_name} (${customer.customer_code}) added to customer directory`,
        });
      }

      for (const tx of recentTxRes.data ?? []) {
        const prodObj = Array.isArray(tx.product)
          ? tx.product[0]
          : (tx.product as { sku?: string; name?: string } | null);
        const actorObj = Array.isArray(tx.actor)
          ? tx.actor[0]
          : (tx.actor as { full_name?: string | null; email?: string | null } | null);
        activityEvents.push({
          id: `inv-${tx.id}`,
          eventType: 'Inventory adjusted',
          timestamp: tx.created_at as string,
          description: `${tx.transaction_type} (${tx.quantity} units) on ${prodObj?.sku ?? 'SKU'} — ${tx.reason}`,
          actor: actorObj?.full_name || actorObj?.email || undefined,
        });
      }

      for (const doc of docsList.slice(0, 4)) {
        activityEvents.push({
          id: `doc-${String(doc.id)}`,
          eventType: 'Document processed',
          timestamp: String(doc.created_at),
          description: `${String(doc.source_type).toUpperCase()} document "${String(doc.original_filename)}" (${String(doc.processing_status)})`,
        });
      }

      activityEvents.sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));

      const hasAnyData =
        totalOrders > 0 || totalCustomers > 0 || totalProducts > 0 || docsList.length > 0;

      res.json({
        organizationId: orgRecord.id,
        range,
        dataAvailable: hasAnyData,
        pendingModulesNote: hasAnyData
          ? 'Live operational metrics synced from your organization workspace.'
          : 'Workspace tables are active. Add customers, products, orders, or upload a purchase order to populate live operational metrics.',
        permissions,
        kpis: {
          totalOrders,
          pendingOrders,
          processedOrders,
          totalCustomers,
          totalProducts,
          lowStockProducts,
          aiAutomationRatePercent,
          hasHistoricalComparison: false,
          totalOrdersDeltaPercent: null,
          pendingOrdersDeltaPercent: null,
          processedOrdersDeltaPercent: null,
          aiRateDeltaPercent: null,
        },
        dailyActivity,
        recentOrders,
        aiOperations: permissions.canViewAiOperations
          ? {
              awaitingProcessing,
              processedDocuments,
              itemsRequiringReview,
              recentAutomationEvents: recentAutomationEvents.slice(0, 5),
            }
          : {
              awaitingProcessing: 0,
              processedDocuments: 0,
              itemsRequiringReview: 0,
              recentAutomationEvents: [],
            },
        recentActivity: activityEvents.slice(0, 10),
      });
    }
  );

  router.get(
    '/organizations/:organizationId/sidebar-counts',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const rawOrgId = req.params.organizationId;
      const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;

      const [docsRes, approvalsRes] = await Promise.all([
        ctx.supabase
          .from('documents')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .in('processing_status', ['Uploaded', 'Pending', 'Processing', 'Needs Review']),
        ctx.supabase
          .from('approval_requests')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .in('status', ['Pending Review', 'Changes Requested']),
      ]);

      const reviewQueue =
        !docsRes.error || !isMissingRelationError(docsRes.error) ? (docsRes.count ?? 0) : 0;
      const pendingApprovals =
        !approvalsRes.error || !isMissingRelationError(approvalsRes.error)
          ? (approvalsRes.count ?? 0)
          : 0;

      res.json({
        pendingApprovals,
        reviewQueue,
      });
    }
  );

  return router;
}
