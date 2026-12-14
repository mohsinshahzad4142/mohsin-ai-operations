import type {
  AiUsageQueryParams,
  AiUsageResponse,
  AnalyticsQueryParams,
  OrganizationAnalyticsResponse,
} from '../types';
import { authorizedApiFetch } from './apiClient';

function buildAnalyticsSearchParams(filters: Partial<AnalyticsQueryParams>): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.dateFrom) query.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) query.set('dateTo', filters.dateTo);
  if (filters.granularity) query.set('granularity', filters.granularity);
  if (filters.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters.customerId) query.set('customerId', filters.customerId);
  return query;
}

function buildAiUsageSearchParams(filters: Partial<AiUsageQueryParams>): URLSearchParams {
  const query = new URLSearchParams();
  if (filters.dateFrom) query.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) query.set('dateTo', filters.dateTo);
  if (filters.requestType && filters.requestType !== 'all') {
    query.set('requestType', filters.requestType);
  }
  if (filters.requestStatus && filters.requestStatus !== 'all') {
    query.set('requestStatus', filters.requestStatus);
  }
  if (filters.modelName && filters.modelName !== 'all') {
    query.set('modelName', filters.modelName);
  }
  if (filters.page) query.set('page', String(filters.page));
  if (filters.pageSize) query.set('pageSize', String(filters.pageSize));
  return query;
}

export async function downloadAuthenticatedCsv(params: {
  path: string;
  accessToken: string;
  fallbackFilename: string;
}): Promise<string> {
  const response = await fetch(params.path, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
    },
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(payload.message || `Export failed with status ${response.status}.`);
  }

  const blob = await response.blob();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const filename = match?.[1] || params.fallbackFilename;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);

  return filename;
}

export const analyticsService = {
  async fetchAnalytics(params: {
    accessToken: string;
    organizationId: string;
    filters: Partial<AnalyticsQueryParams>;
    signal?: AbortSignal;
  }): Promise<OrganizationAnalyticsResponse> {
    const query = buildAnalyticsSearchParams(params.filters);
    return authorizedApiFetch<OrganizationAnalyticsResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/analytics?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async exportAnalyticsCsv(params: {
    accessToken: string;
    organizationId: string;
    filters: Partial<AnalyticsQueryParams>;
  }): Promise<string> {
    const query = buildAnalyticsSearchParams(params.filters);
    return downloadAuthenticatedCsv({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/analytics/export.csv?${query.toString()}`,
      accessToken: params.accessToken,
      fallbackFilename: `analytics-${params.filters.dateFrom ?? 'export'}.csv`,
    });
  },

  async fetchAiUsage(params: {
    accessToken: string;
    organizationId: string;
    filters: Partial<AiUsageQueryParams>;
    signal?: AbortSignal;
  }): Promise<AiUsageResponse> {
    const query = buildAiUsageSearchParams(params.filters);
    return authorizedApiFetch<AiUsageResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/ai-usage?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async exportAiUsageCsv(params: {
    accessToken: string;
    organizationId: string;
    filters: Partial<AiUsageQueryParams>;
  }): Promise<string> {
    const query = buildAiUsageSearchParams(params.filters);
    return downloadAuthenticatedCsv({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/ai-usage/export.csv?${query.toString()}`,
      accessToken: params.accessToken,
      fallbackFilename: `ai-usage-${params.filters.dateFrom ?? 'export'}.csv`,
    });
  },
};
