import { Router } from 'express';
import { defaultAuditService } from '../lib/auditService.ts';
import {
  getParam,
  isMissingRelationError,
  isUniqueViolationError,
  parsePagination,
  sanitizeSearchFilter,
  validateProductCreateBody,
  validateProductPatchBody,
} from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

function normalizeProductRow<T extends Record<string, unknown>>(row: T): T {
  return {
    ...row,
    purchase_price: Number(row.purchase_price ?? 0),
    selling_price: Number(row.selling_price ?? 0),
    stock_quantity: Number(row.stock_quantity ?? 0),
    reserved_quantity: Number(row.reserved_quantity ?? 0),
    minimum_stock_level: Number(row.minimum_stock_level ?? 0),
  };
}

export function createProductsRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/products',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const search = sanitizeSearchFilter(req.query.search);
      const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
      const status = typeof req.query.status === 'string' ? req.query.status : 'active';
      const lowStockOnly = req.query.lowStockOnly === 'true';

      let query = ctx.supabase
        .from('products')
        .select('*', { count: 'exact' })
        .eq('organization_id', organizationId);

      if (status === 'active') {
        query = query.eq('is_active', true);
      } else if (status === 'inactive') {
        query = query.eq('is_active', false);
      }

      if (category && category !== 'All') {
        query = query.eq('category', category);
      }

      if (search) {
        query = query.or(
          `sku.ilike.%${search}%,name.ilike.%${search}%,category.ilike.%${search}%`
        );
      }

      const { data, count, error } = await query
        .order('name', { ascending: true })
        .range(lowStockOnly ? 0 : from, lowStockOnly ? 999 : to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message: 'Product tables have not been migrated in Supabase yet. Run migrations 0004 and 0005.',
          });
          return;
        }
        res.status(500).json({
          error: 'PRODUCTS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load products.'),
        });
        return;
      }

      const normalized = (data ?? []).map((row) => normalizeProductRow(row));
      if (lowStockOnly) {
        const filtered = normalized.filter(
          (item) =>
            Number(item.stock_quantity) - Number(item.reserved_quantity) <=
            Number(item.minimum_stock_level)
        );
        const total = filtered.length;
        const sliced = filtered.slice(from, to + 1);
        res.json({
          items: sliced,
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        });
        return;
      }

      const total = count ?? 0;
      res.json({
        items: normalized,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      });
    }
  );

  router.post(
    '/organizations/:organizationId/products',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const validation = validateProductCreateBody((req.body ?? {}) as Record<string, unknown>);
      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const { initial_stock: initialStock, ...productInsert } = validation.data;

      const { data: created, error } = await ctx.supabase
        .from('products')
        .insert({
          organization_id: organizationId,
          ...productInsert,
          stock_quantity: 0,
          reserved_quantity: 0,
        })
        .select('*')
        .single();

      if (error) {
        if (isUniqueViolationError(error)) {
          res.status(409).json({
            error: 'DUPLICATE_SKU',
            message: 'A product with this SKU already exists in your organization.',
          });
          return;
        }
        res.status(400).json({
          error: 'PRODUCT_CREATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to create product.'),
        });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'product',
        eventType: 'PRODUCT_CREATED',
        entityType: 'product',
        entityId: String(created.id),
        outcome: 'success',
        summary: `Created catalog product ${created.name} (${created.sku}) with initial stock ${initialStock}.`,
        metadata: { sku: created.sku, initialStock },
        correlationId: req.correlationId ?? null,
      });

      if (initialStock > 0) {
        const { data: adjusted, error: stockError } = await ctx.supabase.rpc(
          'adjust_product_inventory_atomic',
          {
            p_org_id: organizationId,
            p_product_id: created.id,
            p_transaction_type: 'Stock In',
            p_quantity_delta: initialStock,
            p_reason: 'Initial opening stock on product creation',
          }
        );

        if (stockError) {
          res.status(201).json({
            product: normalizeProductRow(created),
            warning: `Product created, but initial stock ledger entry failed: ${sanitizePublicErrorMessage(stockError, 'Stock entry unavailable.')}`,
          });
          return;
        }

        res.status(201).json({ product: normalizeProductRow(adjusted as Record<string, unknown>) });
        return;
      }

      res.status(201).json({ product: normalizeProductRow(created) });
    }
  );

  router.get(
    '/organizations/:organizationId/products/:productId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const productId = getParam(req.params.productId);
      if (!isValidUuid(productId)) {
        res.status(400).json({ error: 'INVALID_PRODUCT_ID', message: 'Invalid product ID.' });
        return;
      }

      const [{ data: product, error: productError }, { data: txRows, error: txError }] =
        await Promise.all([
          ctx.supabase
            .from('products')
            .select('*')
            .eq('id', productId)
            .eq('organization_id', organizationId)
            .maybeSingle(),
          ctx.supabase
            .from('inventory_transactions')
            .select(
              '*, order:orders(id, order_number), actor:profiles(id, full_name, email)'
            )
            .eq('product_id', productId)
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: false })
            .limit(50),
        ]);

      if (productError) {
        res.status(500).json({
          error: 'PRODUCT_FETCH_FAILED',
          message: sanitizePublicErrorMessage(productError, 'Unable to load product details.'),
        });
        return;
      }
      if (!product) {
        res.status(404).json({ error: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
        return;
      }
      if (txError) {
        res.status(500).json({
          error: 'PRODUCT_HISTORY_FAILED',
          message: sanitizePublicErrorMessage(txError, 'Unable to load product stock history.'),
        });
        return;
      }

      res.json({
        product: normalizeProductRow(product),
        transactions: txRows ?? [],
      });
    }
  );

  router.patch(
    '/organizations/:organizationId/products/:productId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const productId = getParam(req.params.productId);
      if (!isValidUuid(productId)) {
        res.status(400).json({ error: 'INVALID_PRODUCT_ID', message: 'Invalid product ID.' });
        return;
      }

      const validation = validateProductPatchBody((req.body ?? {}) as Record<string, unknown>);
      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const { data, error } = await ctx.supabase
        .from('products')
        .update(validation.data)
        .eq('id', productId)
        .eq('organization_id', organizationId)
        .select('*')
        .maybeSingle();

      if (error) {
        if (isUniqueViolationError(error)) {
          res.status(409).json({
            error: 'DUPLICATE_SKU',
            message: 'Another product in this organization already uses this SKU.',
          });
          return;
        }
        res.status(400).json({
          error: 'PRODUCT_UPDATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to update product.'),
        });
        return;
      }
      if (!data) {
        res.status(404).json({ error: 'PRODUCT_NOT_FOUND', message: 'Product not found.' });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'product',
        eventType: 'PRODUCT_UPDATED',
        entityType: 'product',
        entityId: productId,
        outcome: 'success',
        summary: `Updated catalog product ${data.name} (${data.sku}).`,
        metadata: { updatedFields: Object.keys(validation.data) },
        correlationId: req.correlationId ?? null,
      });

      res.json({ product: normalizeProductRow(data) });
    }
  );

  return router;
}
