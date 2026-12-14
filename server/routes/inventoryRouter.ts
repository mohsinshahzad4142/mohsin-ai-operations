import { Router } from 'express';
import { defaultAuditService } from '../lib/auditService.ts';
import {
  getParam,
  isMissingRelationError,
  parsePagination,
  validateInventoryAdjustmentBody,
} from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

export function createInventoryRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/inventory/transactions',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const productId = typeof req.query.productId === 'string' ? req.query.productId.trim() : '';
      const transactionType =
        typeof req.query.transactionType === 'string' ? req.query.transactionType.trim() : '';

      let query = ctx.supabase
        .from('inventory_transactions')
        .select(
          '*, product:products(id, sku, name, unit), order:orders(id, order_number), actor:profiles(id, full_name, email)',
          { count: 'exact' }
        )
        .eq('organization_id', organizationId);

      if (productId) {
        if (!isValidUuid(productId)) {
          res.status(400).json({ error: 'INVALID_PRODUCT_ID', message: 'Invalid productId filter.' });
          return;
        }
        query = query.eq('product_id', productId);
      }

      if (transactionType && transactionType !== 'All') {
        query = query.eq('transaction_type', transactionType);
      }

      const { data, count, error } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message: 'Inventory tables have not been migrated in Supabase yet. Run migrations 0004 and 0005.',
          });
          return;
        }
        res.status(500).json({
          error: 'INVENTORY_TRANSACTIONS_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load inventory transactions.'),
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
    '/organizations/:organizationId/inventory/adjust',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const validation = validateInventoryAdjustmentBody((req.body ?? {}) as Record<string, unknown>);
      if (validation.error || !validation.data) {
        res.status(400).json({ error: 'VALIDATION_ERROR', message: validation.error });
        return;
      }

      const { data, error } = await ctx.supabase.rpc('adjust_product_inventory_atomic', {
        p_org_id: organizationId,
        p_product_id: validation.data.productId,
        p_transaction_type: validation.data.transactionType,
        p_quantity_delta: validation.data.quantityDelta,
        p_reason: validation.data.reason,
      });

      if (error) {
        res.status(400).json({
          error: 'INVENTORY_ADJUSTMENT_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to apply inventory adjustment.'),
        });
        return;
      }

      const product = data as Record<string, unknown>;
      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'inventory',
        eventType:
          validation.data.transactionType === 'Stock In'
            ? 'INVENTORY_STOCK_IN'
            : 'INVENTORY_ADJUSTED',
        entityType: 'product',
        entityId: validation.data.productId,
        outcome: 'success',
        summary: `${validation.data.transactionType} (${validation.data.quantityDelta > 0 ? '+' : ''}${validation.data.quantityDelta} units) on ${String(product.sku ?? validation.data.productId)} — ${validation.data.reason}`,
        metadata: {
          transactionType: validation.data.transactionType,
          quantityDelta: validation.data.quantityDelta,
          newStock: Number(product.stock_quantity ?? 0),
        },
        correlationId: req.correlationId ?? null,
      });

      res.json({
        product: {
          ...product,
          purchase_price: Number(product.purchase_price ?? 0),
          selling_price: Number(product.selling_price ?? 0),
          stock_quantity: Number(product.stock_quantity ?? 0),
          reserved_quantity: Number(product.reserved_quantity ?? 0),
          minimum_stock_level: Number(product.minimum_stock_level ?? 0),
        },
      });
    }
  );

  return router;
}
