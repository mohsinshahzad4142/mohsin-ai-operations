import { Router } from 'express';
import { defaultAuditService } from '../lib/auditService.ts';
import {
  ALLOWED_ORDER_SOURCES,
  ALLOWED_ORDER_STATUSES,
  getParam,
  isMissingRelationError,
  parsePagination,
  sanitizeSearchFilter,
  validateOrderPayloadBody,
} from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

function normalizeOrderRow<T extends Record<string, unknown>>(row: T): T {
  return {
    ...row,
    subtotal: Number(row.subtotal ?? 0),
    tax_amount: Number(row.tax_amount ?? 0),
    discount_amount: Number(row.discount_amount ?? 0),
    total_amount: Number(row.total_amount ?? 0),
  };
}

export function createOrdersRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/orders',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const search = sanitizeSearchFilter(req.query.search);
      const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
      const customerId = typeof req.query.customerId === 'string' ? req.query.customerId.trim() : '';

      let matchingCustomerIds: string[] | null = null;
      if (search) {
        const { data: matchedCustomers } = await ctx.supabase
          .from('customers')
          .select('id')
          .eq('organization_id', organizationId)
          .or(`company_name.ilike.%${search}%,customer_code.ilike.%${search}%`)
          .limit(50);

        matchingCustomerIds = (matchedCustomers ?? []).map((c) => c.id as string);
      }

      let query = ctx.supabase
        .from('orders')
        .select(
          '*, customer:customers(id, customer_code, company_name, contact_name, email), order_items(id)',
          { count: 'exact' }
        )
        .eq('organization_id', organizationId);

      if (status && status !== 'All' && ALLOWED_ORDER_STATUSES.has(status)) {
        query = query.eq('status', status);
      }

      if (source && source !== 'All' && ALLOWED_ORDER_SOURCES.has(source)) {
        query = query.eq('source', source);
      }

      if (customerId) {
        if (!isValidUuid(customerId)) {
          res.status(400).json({ error: 'INVALID_CUSTOMER_ID', message: 'Invalid customerId filter.' });
          return;
        }
        query = query.eq('customer_id', customerId);
      }

      if (search) {
        if (matchingCustomerIds && matchingCustomerIds.length > 0) {
          query = query.or(
            `order_number.ilike.%${search}%,customer_id.in.(${matchingCustomerIds.join(',')})`
          );
        } else {
          query = query.ilike('order_number', `%${search}%`);
        }
      }

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message: 'Order tables have not been migrated in Supabase yet. Run migrations 0004 and 0005.',
          });
          return;
        }
        res.status(500).json({
          error: 'ORDERS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load orders.'),
        });
        return;
      }

      const items = (data ?? []).map((row) => {
        const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
        const { order_items: _discard, ...rest } = row as Record<string, unknown>;
        return {
          ...normalizeOrderRow(rest),
          item_count: rawItems.length,
        };
      });

      const total = count ?? 0;
      res.json({
        items,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
  );

  router.post(
    '/organizations/:organizationId/orders',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const validation = validateOrderPayloadBody((req.body ?? {}) as Record<string, unknown>, {
        requireStatusAndSource: true,
      });

      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const payload = validation.data;
      const { data, error } = await ctx.supabase.rpc('create_order_atomic', {
        p_org_id: organizationId,
        p_customer_id: payload.customerId,
        p_status: payload.status,
        p_source: payload.source,
        p_order_date: payload.orderDate,
        p_expected_delivery_date: payload.expectedDeliveryDate,
        p_tax_amount: payload.taxAmount,
        p_discount_amount: payload.discountAmount,
        p_currency: payload.currency,
        p_notes: payload.notes,
        p_items: payload.items,
      });

      if (error) {
        res.status(400).json({
          error: 'ORDER_CREATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to create order.'),
        });
        return;
      }

      const createdOrder = normalizeOrderRow(data as Record<string, unknown>);
      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'order',
        eventType: 'ORDER_CREATED',
        entityType: 'order',
        entityId: String(createdOrder.id ?? ''),
        outcome: 'success',
        summary: `Created order ${String(createdOrder.order_number ?? '')} (${payload.status}) from ${payload.source}.`,
        metadata: {
          orderNumber: createdOrder.order_number,
          status: payload.status,
          source: payload.source,
          itemCount: payload.items.length,
        },
        correlationId: req.correlationId ?? null,
      });

      res.status(201).json({ order: createdOrder });
    }
  );

  router.get(
    '/organizations/:organizationId/orders/:orderId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const orderId = getParam(req.params.orderId);
      if (!isValidUuid(orderId)) {
        res.status(400).json({ error: 'INVALID_ORDER_ID', message: 'Invalid order ID.' });
        return;
      }

      const { data: order, error: orderError } = await ctx.supabase
        .from('orders')
        .select(
          '*, customer:customers(id, customer_code, company_name, contact_name, email, phone, billing_address, shipping_address, tax_number)'
        )
        .eq('id', orderId)
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (orderError) {
        res.status(500).json({
          error: 'ORDER_FETCH_FAILED',
          message: sanitizePublicErrorMessage(orderError, 'Unable to load order details.'),
        });
        return;
      }
      if (!order) {
        res.status(404).json({ error: 'ORDER_NOT_FOUND', message: 'Order not found.' });
        return;
      }

      const [{ data: items, error: itemsError }, { data: transactions, error: txError }] =
        await Promise.all([
          ctx.supabase
            .from('order_items')
            .select(
              '*, product:products(id, sku, name, unit, stock_quantity, reserved_quantity, is_active)'
            )
            .eq('order_id', orderId)
            .order('created_at', { ascending: true }),
          ctx.supabase
            .from('inventory_transactions')
            .select(
              '*, product:products(id, sku, name, unit), actor:profiles(id, full_name, email)'
            )
            .eq('order_id', orderId)
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: false }),
        ]);

      if (itemsError) {
        res.status(500).json({
          error: 'ORDER_ITEMS_FAILED',
          message: sanitizePublicErrorMessage(itemsError, 'Unable to load order line items.'),
        });
        return;
      }
      if (txError) {
        res.status(500).json({
          error: 'ORDER_HISTORY_FAILED',
          message: sanitizePublicErrorMessage(txError, 'Unable to load order history.'),
        });
        return;
      }

      const normalizedItems = (items ?? []).map((item) => ({
        ...item,
        quantity: Number(item.quantity),
        unit_price: Number(item.unit_price),
        discount: Number(item.discount),
        line_total: Number(item.line_total),
      }));

      res.json({
        order: normalizeOrderRow(order as Record<string, unknown>),
        customer: (order as Record<string, unknown>).customer ?? null,
        items: normalizedItems,
        transactions: transactions ?? [],
      });
    }
  );

  router.patch(
    '/organizations/:organizationId/orders/:orderId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const orderId = getParam(req.params.orderId);
      if (!isValidUuid(orderId)) {
        res.status(400).json({ error: 'INVALID_ORDER_ID', message: 'Invalid order ID.' });
        return;
      }

      const validation = validateOrderPayloadBody((req.body ?? {}) as Record<string, unknown>, {
        requireStatusAndSource: false,
      });

      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const payload = validation.data;
      const { data, error } = await ctx.supabase.rpc('update_draft_order_atomic', {
        p_org_id: organizationId,
        p_order_id: orderId,
        p_customer_id: payload.customerId,
        p_order_date: payload.orderDate,
        p_expected_delivery_date: payload.expectedDeliveryDate,
        p_tax_amount: payload.taxAmount,
        p_discount_amount: payload.discountAmount,
        p_notes: payload.notes,
        p_items: payload.items,
      });

      if (error) {
        res.status(400).json({
          error: 'ORDER_UPDATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to update draft order.'),
        });
        return;
      }

      const updatedOrder = normalizeOrderRow(data as Record<string, unknown>);
      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'order',
        eventType: 'ORDER_DRAFT_UPDATED',
        entityType: 'order',
        entityId: orderId,
        outcome: 'success',
        summary: `Updated draft order ${String(updatedOrder.order_number ?? orderId)}.`,
        metadata: { itemCount: payload.items.length },
        correlationId: req.correlationId ?? null,
      });

      res.json({ order: updatedOrder });
    }
  );

  router.post(
    '/organizations/:organizationId/orders/:orderId/transition',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const orderId = getParam(req.params.orderId);
      if (!isValidUuid(orderId)) {
        res.status(400).json({ error: 'INVALID_ORDER_ID', message: 'Invalid order ID.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const targetStatus = typeof body.targetStatus === 'string' ? body.targetStatus.trim() : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 300) : null;

      if (!ALLOWED_ORDER_STATUSES.has(targetStatus)) {
        res.status(400).json({ error: 'INVALID_TARGET_STATUS', message: 'Invalid target order status.' });
        return;
      }

      const { data, error } = await ctx.supabase.rpc('transition_order_status_atomic', {
        p_org_id: organizationId,
        p_order_id: orderId,
        p_target_status: targetStatus,
        p_reason: reason || null,
      });

      if (error) {
        res.status(400).json({
          error: 'ORDER_TRANSITION_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to transition order status.'),
        });
        return;
      }

      const transitioned = normalizeOrderRow(data as Record<string, unknown>);
      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'order',
        eventType:
          targetStatus === 'Cancelled' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_TRANSITIONED',
        entityType: 'order',
        entityId: orderId,
        outcome: targetStatus === 'Cancelled' ? 'warning' : 'success',
        summary: `Transitioned order ${String(transitioned.order_number ?? orderId)} to ${targetStatus}.`,
        metadata: { targetStatus, reason: reason ?? null },
        correlationId: req.correlationId ?? null,
      });

      res.json({ order: transitioned });
    }
  );

  return router;
}
