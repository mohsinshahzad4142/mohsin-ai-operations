import type { ActivityRange, OrganizationDashboardPayload } from '../types';

export const dashboardService = {
  async fetchOrganizationDashboard(params: {
    accessToken: string;
    organizationId: string;
    range: ActivityRange;
    signal?: AbortSignal;
  }): Promise<OrganizationDashboardPayload> {
    const query = new URLSearchParams({ range: params.range }).toString();
    const response = await fetch(
      `/api/organizations/${encodeURIComponent(params.organizationId)}/dashboard?${query}`,
      {
        method: 'GET',
        signal: params.signal,
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      }
    );

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const message =
        typeof payload.message === 'string' && payload.message
          ? payload.message
          : `Dashboard request failed with status ${response.status}.`;
      throw new Error(message);
    }

    return payload as unknown as OrganizationDashboardPayload;
  },
};
