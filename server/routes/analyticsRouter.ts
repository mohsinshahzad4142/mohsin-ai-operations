import { Router } from 'express';
import {
  aggregateAiUsageSummary,
  buildOrganizationAnalytics,
  fetchAiUsageRows,
  parseAiUsageFilters,
  parseAnalyticsFilters,
} from '../analytics/analyticsService.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { getParam, parsePagination } from '../lib/businessValidation.ts';
import { buildCsvDocument, sanitizeExportFilename } from '../lib/csvExport.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import { createStandardRateLimitMiddleware } from '../middleware/rateLimitMiddleware.ts';

const exportRateLimit = createStandardRateLimitMiddleware({
  limitPerMinute: 20,
  errorCode: 'EXPORT_RATE_LIMITED',
});

export function createAnalyticsRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/analytics',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const organizationId = getParam(req.params.organizationId);
      const filters = parseAnalyticsFilters(req.query as Record<string, unknown>);

      const { data: orgRecord, error: orgError } = await ctx.supabase
        .from('organizations')
        .select('id, name')
        .eq('id', organizationId)
        .maybeSingle();

      if (orgError || !orgRecord) {
        res.status(403).json({
          error: 'ORGANIZATION_ACCESS_DENIED',
          message: 'Unable to access analytics for the selected organization.',
        });
        return;
      }

      try {
        const analytics = await buildOrganizationAnalytics({
          supabase: ctx.supabase,
          organizationId: orgRecord.id,
          organizationName: orgRecord.name,
          role,
          filters,
        });
        res.json(analytics);
      } catch (err) {
        const message = sanitizePublicErrorMessage(
          err instanceof Error ? { message: err.message } : null,
          'Unable to compute organization analytics.'
        );
        res.status(500).json({
          error: 'ANALYTICS_FETCH_FAILED',
          message,
        });
      }
    }
  );

  router.get(
    '/organizations/:organizationId/analytics/export.csv',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    exportRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const organizationId = getParam(req.params.organizationId);
      const filters = parseAnalyticsFilters(req.query as Record<string, unknown>);

      const { data: orgRecord, error: orgError } = await ctx.supabase
        .from('organizations')
        .select('id, name')
        .eq('id', organizationId)
        .maybeSingle();

      if (orgError || !orgRecord) {
        res.status(403).json({
          error: 'ORGANIZATION_ACCESS_DENIED',
          message: 'Unable to export analytics for the selected organization.',
        });
        return;
      }

      try {
        const analytics = await buildOrganizationAnalytics({
          supabase: ctx.supabase,
          organizationId: orgRecord.id,
          organizationName: orgRecord.name,
          role,
          filters,
        });

        const headers = [
          'Period Bucket',
          'Period Label',
          'Total Orders',
          'Processed Orders',
          'Pending Orders',
          'Cancelled Orders',
          `Committed Order Value (${analytics.orderValueAnalytics.primaryCurrency})`,
          'Stock In Units',
          'Stock Out Units',
          'Adjustment Units',
          'Reservation Units',
        ];

        const movementByBucket = new Map(
          analytics.inventoryAnalytics.movementTrend.map((m) => [m.bucket, m])
        );
        const valueByBucket = new Map(
          analytics.orderValueAnalytics.valueTrend.map((v) => [v.bucket, v])
        );

        const rows = analytics.orderAnalytics.volumeTrend.map((bucketRow) => {
          const mv = movementByBucket.get(bucketRow.bucket);
          const val = valueByBucket.get(bucketRow.bucket);
          return [
            bucketRow.bucket,
            bucketRow.label,
            bucketRow.totalOrders,
            bucketRow.processedOrders,
            bucketRow.pendingOrders,
            bucketRow.cancelledOrders,
            val ? val.primaryCurrencyValue : 0,
            mv?.stockIn ?? 0,
            mv?.stockOut ?? 0,
            mv?.adjustments ?? 0,
            mv?.reservations ?? 0,
          ];
        });

        const csv = buildCsvDocument(headers, rows);
        const filename = sanitizeExportFilename(
          `analytics-${filters.dateFrom}-to-${filters.dateTo}.csv`
        );

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'export',
          eventType: 'EXPORT_DOWNLOADED',
          entityType: 'analytics_report',
          entityId: organizationId,
          outcome: 'success',
          summary: `Exported organization analytics CSV (${filters.dateFrom} to ${filters.dateTo}, ${rows.length} rows).`,
          metadata: {
            dateFrom: filters.dateFrom,
            dateTo: filters.dateTo,
            granularity: filters.granularity,
            rowCount: rows.length,
          },
          correlationId: req.correlationId ?? null,
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(csv);
      } catch (err) {
        const message = sanitizePublicErrorMessage(
          err instanceof Error ? { message: err.message } : null,
          'Unable to export analytics CSV.'
        );
        res.status(500).json({
          error: 'ANALYTICS_EXPORT_FAILED',
          message,
        });
      }
    }
  );

  router.get(
    '/organizations/:organizationId/ai-usage',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const filters = parseAiUsageFilters(req.query as Record<string, unknown>);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);

      try {
        const { rows, missingTable } = await fetchAiUsageRows({
          supabase: ctx.supabase,
          organizationId,
          filters,
        });

        const summary = aggregateAiUsageSummary(rows);
        const pagedItems = rows.slice(from, to + 1);
        const total = rows.length;

        res.json({
          organizationId,
          missingTable,
          filters,
          summary,
          items: pagedItems,
          total,
          page,
          pageSize,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        });
      } catch (err) {
        const message = sanitizePublicErrorMessage(
          err instanceof Error ? { message: err.message } : null,
          'Unable to load AI usage metrics.'
        );
        res.status(500).json({
          error: 'AI_USAGE_FETCH_FAILED',
          message,
        });
      }
    }
  );

  router.get(
    '/organizations/:organizationId/ai-usage/export.csv',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    exportRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const organizationId = getParam(req.params.organizationId);
      const filters = parseAiUsageFilters(req.query as Record<string, unknown>);

      try {
        const { rows } = await fetchAiUsageRows({
          supabase: ctx.supabase,
          organizationId,
          filters,
        });

        const headers = [
          'Timestamp',
          'Request ID',
          'Feature',
          'Provider',
          'Model',
          'Status',
          'Error Code',
          'Input Tokens',
          'Output Tokens',
          'Total Tokens',
          'Token Telemetry Source',
          'Duration (ms)',
          'Correlation ID',
        ];

        const csvRows = rows.map((r) => [
          r.createdAt,
          r.id,
          r.requestType,
          r.provider,
          r.modelName,
          r.requestStatus,
          r.errorCode ?? '',
          r.inputTokens !== null ? r.inputTokens : 'Unavailable',
          r.outputTokens !== null ? r.outputTokens : 'Unavailable',
          r.totalTokens !== null ? r.totalTokens : 'Unavailable',
          r.tokenCountSource,
          r.durationMs !== null ? r.durationMs : 'Unavailable',
          r.correlationId ?? '',
        ]);

        const csv = buildCsvDocument(headers, csvRows);
        const filename = sanitizeExportFilename(
          `ai-usage-${filters.dateFrom}-to-${filters.dateTo}.csv`
        );

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'export',
          eventType: 'EXPORT_DOWNLOADED',
          entityType: 'ai_usage_logs',
          entityId: organizationId,
          outcome: 'success',
          summary: `Exported AI usage CSV (${filters.dateFrom} to ${filters.dateTo}, ${csvRows.length} rows).`,
          metadata: {
            dateFrom: filters.dateFrom,
            dateTo: filters.dateTo,
            requestType: filters.requestType,
            rowCount: csvRows.length,
          },
          correlationId: req.correlationId ?? null,
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(csv);
      } catch (err) {
        const message = sanitizePublicErrorMessage(
          err instanceof Error ? { message: err.message } : null,
          'Unable to export AI usage CSV.'
        );
        res.status(500).json({
          error: 'AI_USAGE_EXPORT_FAILED',
          message,
        });
      }
    }
  );

  return router;
}
