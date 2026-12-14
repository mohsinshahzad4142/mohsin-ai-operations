import type { AuditLogsResponse } from '../types';
import { downloadAuthenticatedCsv } from './analyticsService';
import { authorizedApiFetch } from './apiClient';

export interface AuditLogQueryParams {
  search?: string;
  category?: string;
  outcome?: string;
  actorUserId?: string;
  entityType?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
}

function buildAuditSearchParams(filters: AuditLogQueryParams): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.search?.trim()) query.set('search', filters.search.trim());
  if (filters.category && filters.category !== 'all') query.set('category', filters.category);
  if (filters.outcome && filters.outcome !== 'all') query.set('outcome', filters.outcome);
  if (filters.actorUserId) query.set('actorUserId', filters.actorUserId);
  if (filters.entityType && filters.entityType !== 'all') {
    query.set('entityType', filters.entityType);
  }
  if (filters.dateFrom) query.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) query.set('dateTo', filters.dateTo);
  if (filters.page) query.set('page', String(filters.page));
  if (filters.pageSize) query.set('pageSize', String(filters.pageSize));
  return query;
}

export type AuthAuditEventType =
  | 'AUTH_LOGIN_SUCCESS'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOGOUT'
  | 'AUTH_PASSWORD_RESET_REQUESTED'
  | 'AUTH_PASSWORD_UPDATED'
  | 'AUTH_SESSION_EXPIRED';

export const auditService = {
  async listAuditLogs(params: {
    accessToken: string;
    organizationId: string;
    filters: AuditLogQueryParams;
    signal?: AbortSignal;
  }): Promise<AuditLogsResponse> {
    const query = buildAuditSearchParams(params.filters);
    return authorizedApiFetch<AuditLogsResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/audit-logs?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async exportAuditLogsCsv(params: {
    accessToken: string;
    organizationId: string;
    filters: AuditLogQueryParams;
  }): Promise<string> {
    const query = buildAuditSearchParams(params.filters);
    return downloadAuthenticatedCsv({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/audit-logs/export.csv?${query.toString()}`,
      accessToken: params.accessToken,
      fallbackFilename: 'audit-logs.csv',
    });
  },

  async reportAuthEvent(params: {
    eventType: AuthAuditEventType;
    accessToken?: string | null;
    organizationId?: string | null;
    reason?: string;
  }): Promise<void> {
    try {
      await fetch('/api/audit/auth-event', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(params.accessToken ? { Authorization: `Bearer ${params.accessToken}` } : {}),
        },
        body: JSON.stringify({
          eventType: params.eventType,
          organizationId: params.organizationId ?? undefined,
          reason: params.reason,
        }),
      });
    } catch {
      // Non-blocking audit notification; never interrupt auth UX
    }
  },
};
