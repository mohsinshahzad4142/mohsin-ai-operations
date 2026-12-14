import { Router } from 'express';
import { defaultAuditService } from '../lib/auditService.ts';
import {
  getParam,
  isMissingRelationError,
  isUniqueViolationError,
  parsePagination,
  sanitizeSearchFilter,
  validateCustomerCreateBody,
  validateCustomerPatchBody,
} from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

export function createCustomersRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/customers',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const search = sanitizeSearchFilter(req.query.search);
      const archivedFilter = typeof req.query.archived === 'string' ? req.query.archived : 'active';

      let query = ctx.supabase
        .from('customers')
        .select('*', { count: 'exact' })
        .eq('organization_id', organizationId);

      if (archivedFilter === 'active') {
        query = query.eq('is_archived', false);
      } else if (archivedFilter === 'archived') {
        query = query.eq('is_archived', true);
      }

      if (search) {
        query = query.or(
          `customer_code.ilike.%${search}%,company_name.ilike.%${search}%,contact_name.ilike.%${search}%,email.ilike.%${search}%`
        );
      }

      const { data, count, error } = await query
        .order('company_name', { ascending: true })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message: 'Customer tables have not been migrated in Supabase yet. Run migrations 0004 and 0005.',
          });
          return;
        }
        res.status(500).json({
          error: 'CUSTOMERS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load customers.'),
        });
        return;
      }

      const total = count ?? 0;
      res.json({
        items: data ?? [],
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
  );

  router.post(
    '/organizations/:organizationId/customers',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const validation = validateCustomerCreateBody((req.body ?? {}) as Record<string, unknown>);
      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const { data, error } = await ctx.supabase
        .from('customers')
        .insert({
          organization_id: organizationId,
          ...validation.data,
        })
        .select('*')
        .single();

      if (error) {
        if (isUniqueViolationError(error)) {
          res.status(409).json({
            error: 'DUPLICATE_CUSTOMER_CODE',
            message: 'A customer with this customer code already exists in your organization.',
          });
          return;
        }
        res.status(400).json({
          error: 'CUSTOMER_CREATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to create customer.'),
        });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'customer',
        eventType: 'CUSTOMER_CREATED',
        entityType: 'customer',
        entityId: String(data.id),
        outcome: 'success',
        summary: `Added customer ${data.company_name} (${data.customer_code}).`,
        metadata: { customerCode: data.customer_code },
        correlationId: req.correlationId ?? null,
      });

      res.status(201).json({ customer: data });
    }
  );

  router.get(
    '/organizations/:organizationId/customers/:customerId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const customerId = getParam(req.params.customerId);
      if (!isValidUuid(customerId)) {
        res.status(400).json({ error: 'INVALID_CUSTOMER_ID', message: 'Invalid customer ID.' });
        return;
      }

      const [{ data: customer, error: customerError }, { data: orders, error: ordersError }] =
        await Promise.all([
          ctx.supabase
            .from('customers')
            .select('*')
            .eq('id', customerId)
            .eq('organization_id', organizationId)
            .maybeSingle(),
          ctx.supabase
            .from('orders')
            .select('*')
            .eq('customer_id', customerId)
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: false })
            .limit(50),
        ]);

      if (customerError) {
        res.status(500).json({
          error: 'CUSTOMER_FETCH_FAILED',
          message: sanitizePublicErrorMessage(customerError, 'Unable to load customer details.'),
        });
        return;
      }
      if (!customer) {
        res.status(404).json({ error: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
        return;
      }
      if (ordersError) {
        res.status(500).json({
          error: 'CUSTOMER_ORDERS_FAILED',
          message: sanitizePublicErrorMessage(ordersError, 'Unable to load customer order history.'),
        });
        return;
      }

      const orderRows = (orders ?? []).map((row) => ({
        ...row,
        subtotal: Number(row.subtotal ?? 0),
        tax_amount: Number(row.tax_amount ?? 0),
        discount_amount: Number(row.discount_amount ?? 0),
        total_amount: Number(row.total_amount ?? 0),
      }));

      const nonCancelled = orderRows.filter((o) => o.status !== 'Cancelled');
      const totalSpent = nonCancelled.reduce((sum, o) => sum + o.total_amount, 0);
      const activeOrders = orderRows.filter((o) =>
        ['Draft', 'Pending', 'Confirmed', 'Processing', 'Shipped'].includes(o.status)
      ).length;
      const deliveredOrders = orderRows.filter((o) => o.status === 'Delivered').length;

      res.json({
        customer,
        summary: {
          totalOrders: orderRows.length,
          activeOrders,
          deliveredOrders,
          totalSpent: Math.round(totalSpent * 100) / 100,
          currency: orderRows[0]?.currency ?? 'USD',
        },
        orders: orderRows,
      });
    }
  );

  router.patch(
    '/organizations/:organizationId/customers/:customerId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const customerId = getParam(req.params.customerId);
      if (!isValidUuid(customerId)) {
        res.status(400).json({ error: 'INVALID_CUSTOMER_ID', message: 'Invalid customer ID.' });
        return;
      }

      const validation = validateCustomerPatchBody((req.body ?? {}) as Record<string, unknown>);
      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const { data, error } = await ctx.supabase
        .from('customers')
        .update(validation.data)
        .eq('id', customerId)
        .eq('organization_id', organizationId)
        .select('*')
        .maybeSingle();

      if (error) {
        if (isUniqueViolationError(error)) {
          res.status(409).json({
            error: 'DUPLICATE_CUSTOMER_CODE',
            message: 'Another customer in this organization already uses this customer code.',
          });
          return;
        }
        res.status(400).json({
          error: 'CUSTOMER_UPDATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to update customer.'),
        });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'customer',
        eventType: validation.data.is_archived === true ? 'CUSTOMER_ARCHIVED' : 'CUSTOMER_UPDATED',
        entityType: 'customer',
        entityId: customerId,
        outcome: 'success',
        summary: `Updated customer ${data.company_name} (${data.customer_code}).`,
        metadata: { updatedFields: Object.keys(validation.data) },
        correlationId: req.correlationId ?? null,
      });

      res.json({ customer: data });
    }
  );

  router.delete(
    '/organizations/:organizationId/customers/:customerId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const customerId = getParam(req.params.customerId);
      if (!isValidUuid(customerId)) {
        res.status(400).json({ error: 'INVALID_CUSTOMER_ID', message: 'Invalid customer ID.' });
        return;
      }

      const { count: orderCount, error: orderCheckError } = await ctx.supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', customerId)
        .eq('organization_id', organizationId);

      if (orderCheckError) {
        res.status(500).json({
          error: 'CUSTOMER_CHECK_FAILED',
          message: sanitizePublicErrorMessage(orderCheckError, 'Unable to verify customer order history.'),
        });
        return;
      }

      if ((orderCount ?? 0) > 0) {
        if (req.query.mode === 'archive') {
          const { data: archived, error: archiveError } = await ctx.supabase
            .from('customers')
            .update({ is_archived: true })
            .eq('id', customerId)
            .eq('organization_id', organizationId)
            .select('*')
            .single();

          if (archiveError) {
            res.status(400).json({
              error: 'CUSTOMER_ARCHIVE_FAILED',
              message: sanitizePublicErrorMessage(archiveError, 'Unable to archive customer.'),
            });
            return;
          }

          void defaultAuditService.recordEvent({
            supabase: ctx.supabase,
            organizationId,
            actorUserId: ctx.user.id,
            actorRole: req.orgRole ?? null,
            category: 'customer',
            eventType: 'CUSTOMER_ARCHIVED',
            entityType: 'customer',
            entityId: customerId,
            outcome: 'success',
            summary: `Archived customer ${archived.company_name} (${archived.customer_code}).`,
            correlationId: req.correlationId ?? null,
          });

          res.json({ archived: true, customer: archived });
          return;
        }

        res.status(409).json({
          error: 'CUSTOMER_HAS_ORDERS',
          message:
            'This customer has existing order history and cannot be permanently deleted. Archive the customer instead to preserve financial and audit records.',
        });
        return;
      }

      const { data, error } = await ctx.supabase
        .from('customers')
        .delete()
        .eq('id', customerId)
        .eq('organization_id', organizationId)
        .select('id, company_name, customer_code')
        .maybeSingle();

      if (error) {
        res.status(400).json({
          error: 'CUSTOMER_DELETE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to delete customer.'),
        });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'CUSTOMER_NOT_FOUND', message: 'Customer not found.' });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'customer',
        eventType: 'CUSTOMER_DELETED',
        entityType: 'customer',
        entityId: customerId,
        outcome: 'warning',
        summary: `Deleted unused customer ${data.company_name} (${data.customer_code}).`,
        correlationId: req.correlationId ?? null,
      });

      res.json({ deleted: true, id: data.id });
    }
  );

  return router;
}
