import { Router } from 'express';
import { getServerConfig } from '../config.ts';
import {
  AuditServiceError,
  defaultAuditService,
  type AuditOutcome,
} from '../lib/auditService.ts';
import {
  getParam,
  isMissingRelationError,
  parsePagination,
} from '../lib/businessValidation.ts';
import { buildCsvDocument, sanitizeExportFilename } from '../lib/csvExport.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  createAnonSupabaseClient,
  createUserScopedSupabaseClient,
} from '../lib/supabaseServer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type OrgRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import { createStandardRateLimitMiddleware } from '../middleware/rateLimitMiddleware.ts';

const auditExportRateLimit = createStandardRateLimitMiddleware({
  limitPerMinute: 20,
  errorCode: 'EXPORT_RATE_LIMITED',
});

const authEventRateLimit = createStandardRateLimitMiddleware({
  limitPerMinute: 25,
  errorCode: 'AUDIT_RATE_LIMITED',
});

const ALLOWED_CLIENT_AUTH_EVENTS = new Set([
  'AUTH_LOGIN_SUCCESS',
  'AUTH_LOGIN_FAILED',
  'AUTH_LOGOUT',
  'AUTH_PASSWORD_RESET_REQUESTED',
  'AUTH_PASSWORD_UPDATED',
  'AUTH_SESSION_EXPIRED',
]);

export function createAuditRouter(): Router {
  const router = Router();

  router.get(
    '/organizations/:organizationId/audit-logs',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const category = typeof req.query.category === 'string' ? req.query.category : 'all';
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : 'all';
      const actorUserId =
        typeof req.query.actorUserId === 'string' && isValidUuid(req.query.actorUserId)
          ? req.query.actorUserId
          : undefined;
      const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : 'all';
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;

      const canViewSecurityEvents = role === 'Owner' || role === 'Admin';
      if (category === 'security' && !canViewSecurityEvents) {
        res.status(403).json({
          error: 'INSUFFICIENT_ROLE',
          message: 'Only organization Owners and Admins may access security audit events.',
        });
        return;
      }

      try {
        const result = await defaultAuditService.listAuditLogs({
          supabase: ctx.supabase,
          organizationId,
          callerRole: role,
          page,
          pageSize,
          from,
          to,
          search,
          category,
          outcome,
          actorUserId,
          entityType,
          dateFrom,
          dateTo,
        });

        // Compute light summary counts for the org (respecting RBAC security restriction)
        let failureCountQuery = ctx.supabase
          .from('audit_logs')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .eq('outcome', 'failure');
        let warningCountQuery = ctx.supabase
          .from('audit_logs')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', organizationId)
          .eq('outcome', 'warning');

        if (!canViewSecurityEvents) {
          failureCountQuery = failureCountQuery.neq('category', 'security');
          warningCountQuery = warningCountQuery.neq('category', 'security');
        }

        const [failureRes, warningRes, securityRes] = await Promise.all([
          failureCountQuery,
          warningCountQuery,
          canViewSecurityEvents
            ? ctx.supabase
                .from('audit_logs')
                .select('id', { count: 'exact', head: true })
                .eq('organization_id', organizationId)
                .eq('category', 'security')
            : Promise.resolve({ count: 0, error: null }),
        ]);

        res.json({
          ...result,
          summary: {
            totalMatching: result.total,
            failureCount: failureRes.count ?? 0,
            warningCount: warningRes.count ?? 0,
            securityCount: canViewSecurityEvents ? (securityRes.count ?? 0) : null,
          },
        });
      } catch (err) {
        if (err instanceof AuditServiceError) {
          res.status(err.httpStatus).json({
            error: err.code,
            message: err.message,
          });
          return;
        }
        const message = sanitizePublicErrorMessage(
          err instanceof Error ? { message: err.message } : null,
          'Unable to fetch organization audit logs.'
        );
        res.status(500).json({
          error: 'AUDIT_LOGS_FETCH_FAILED',
          message,
        });
      }
    }
  );

  router.get(
    '/organizations/:organizationId/audit-logs/export.csv',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    auditExportRateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      const role = req.orgRole;
      if (!ctx || !role) return;

      const organizationId = getParam(req.params.organizationId);
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const category = typeof req.query.category === 'string' ? req.query.category : 'all';
      const outcome = typeof req.query.outcome === 'string' ? req.query.outcome : 'all';
      const actorUserId =
        typeof req.query.actorUserId === 'string' && isValidUuid(req.query.actorUserId)
          ? req.query.actorUserId
          : undefined;
      const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : 'all';
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;

      if (category === 'security' && role !== 'Owner' && role !== 'Admin') {
        res.status(403).json({
          error: 'INSUFFICIENT_ROLE',
          message: 'Only organization Owners and Admins may export security audit events.',
        });
        return;
      }

      try {
        const result = await defaultAuditService.listAuditLogs({
          supabase: ctx.supabase,
          organizationId,
          callerRole: role,
          page: 1,
          pageSize: 1000,
          from: 0,
          to: 999,
          search,
          category,
          outcome,
          actorUserId,
          entityType,
          dateFrom,
          dateTo,
        });

        const headers = [
          'Timestamp',
          'Event ID',
          'Category',
          'Event Type',
          'Outcome',
          'Actor',
          'Actor Role',
          'Entity Type',
          'Entity ID',
          'Summary',
          'Correlation ID',
          'Metadata JSON',
        ];

        const csvRows = result.items.map((item) => [
          item.created_at,
          item.id,
          item.category,
          item.event_type,
          item.outcome,
          item.actor_name ?? 'Team Member',
          item.actor_role ?? '',
          item.entity_type,
          item.entity_id ?? '',
          item.summary,
          item.correlation_id ?? '',
          JSON.stringify(item.metadata ?? {}),
        ]);

        const csv = buildCsvDocument(headers, csvRows);
        const filename = sanitizeExportFilename(
          `audit-logs-${dateFrom || 'all'}-to-${dateTo || 'latest'}.csv`
        );

        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: role,
          category: 'export',
          eventType: 'EXPORT_DOWNLOADED',
          entityType: 'audit_logs',
          entityId: organizationId,
          outcome: 'success',
          summary: `Exported audit log CSV (${csvRows.length} events).`,
          metadata: {
            category,
            outcome,
            rowCount: csvRows.length,
          },
          correlationId: req.correlationId ?? null,
        });

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Cache-Control', 'no-store');
        res.send(csv);
      } catch (err) {
        if (err instanceof AuditServiceError) {
          res.status(err.httpStatus).json({
            error: err.code,
            message: err.message,
          });
          return;
        }
        res.status(500).json({
          error: 'AUDIT_EXPORT_FAILED',
          message: 'Unable to export audit log CSV.',
        });
      }
    }
  );

  router.post('/audit/auth-event', authEventRateLimit, async (req: RequestWithAuth, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';

    if (!ALLOWED_CLIENT_AUTH_EVENTS.has(eventType)) {
      res.status(400).json({
        error: 'INVALID_AUTH_EVENT',
        message: 'Unsupported authentication audit event type.',
      });
      return;
    }

    const config = getServerConfig();
    if (!config.supabaseConfigured) {
      res.status(202).json({ recorded: false, reason: 'supabase_unconfigured' });
      return;
    }

    const authHeader = req.headers.authorization;
    const accessToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';

    const outcome: AuditOutcome =
      eventType === 'AUTH_LOGIN_FAILED'
        ? 'failure'
        : eventType === 'AUTH_SESSION_EXPIRED'
          ? 'warning'
          : 'success';

    const category =
      eventType === 'AUTH_LOGIN_FAILED' || eventType === 'AUTH_SESSION_EXPIRED'
        ? 'security'
        : 'auth';

    const reasonHint =
      typeof body.reason === 'string' && body.reason.trim()
        ? body.reason.trim().slice(0, 120)
        : undefined;

    if (accessToken) {
      const anonClient = createAnonSupabaseClient();
      const userClient = createUserScopedSupabaseClient(accessToken);
      if (anonClient && userClient) {
        const { data } = await anonClient.auth.getUser(accessToken);
        if (data.user) {
          let verifiedOrgId: string | null = null;
          let verifiedRole: OrgRole | null = null;

          const requestedOrgId =
            typeof body.organizationId === 'string' ? body.organizationId.trim() : '';
          if (requestedOrgId && isValidUuid(requestedOrgId)) {
            const { data: membership, error: memError } = await userClient
              .from('organization_members')
              .select('role')
              .eq('organization_id', requestedOrgId)
              .eq('user_id', data.user.id)
              .maybeSingle();

            if (!memError && membership && !isMissingRelationError(memError)) {
              verifiedOrgId = requestedOrgId;
              verifiedRole = membership.role as OrgRole;
            }
          }

          await defaultAuditService.recordEvent({
            supabase: userClient,
            organizationId: verifiedOrgId,
            actorUserId: data.user.id,
            actorRole: verifiedRole,
            category,
            eventType,
            entityType: 'user_session',
            entityId: data.user.id,
            outcome,
            summary:
              eventType === 'AUTH_LOGIN_SUCCESS'
                ? 'User signed in to workspace session.'
                : eventType === 'AUTH_LOGOUT'
                  ? 'User signed out of workspace session.'
                  : eventType === 'AUTH_PASSWORD_UPDATED'
                    ? 'User updated account password.'
                    : eventType === 'AUTH_SESSION_EXPIRED'
                      ? 'Workspace session expired or failed token verification.'
                      : `Authentication event ${eventType} recorded.`,
            metadata: reasonHint ? { reason: reasonHint } : {},
            correlationId: req.correlationId ?? null,
          });

          res.status(201).json({ recorded: true });
          return;
        }
      }
    }

    // Pre-auth events (e.g. AUTH_LOGIN_FAILED or AUTH_PASSWORD_RESET_REQUESTED)
    // Never accept unauthenticated cross-tenant org IDs or store plaintext emails/secrets.
    await defaultAuditService.recordEvent({
      organizationId: null,
      actorUserId: null,
      actorRole: 'Anonymous',
      category,
      eventType,
      entityType: 'authentication',
      entityId: null,
      outcome,
      summary:
        eventType === 'AUTH_LOGIN_FAILED'
          ? 'Failed sign-in attempt rejected by identity provider.'
          : eventType === 'AUTH_PASSWORD_RESET_REQUESTED'
            ? 'Password reset flow initiated.'
            : `Pre-authentication event ${eventType} observed.`,
      metadata: reasonHint ? { reason: reasonHint } : {},
      correlationId: req.correlationId ?? null,
    });

    res.status(202).json({ recorded: true });
  });

  return router;
}
