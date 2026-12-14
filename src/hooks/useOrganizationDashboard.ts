import { useCallback, useEffect, useState } from 'react';
import { useAuthSession } from './useAuthSession';
import { dashboardService } from '../services/dashboardService';
import type { ActivityRange, OrganizationDashboardPayload } from '../types';

export function useOrganizationDashboard(initialRange: ActivityRange = '7d') {
  const { session, activeOrganization } = useAuthSession();
  const [range, setRange] = useState<ActivityRange>(initialRange);
  const [data, setData] = useState<OrganizationDashboardPayload | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const refetch = useCallback(() => {
    setReloadToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    const accessToken = session?.access_token;
    const organizationId = activeOrganization?.id;

    if (!accessToken || !organizationId) {
      setData(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setError(null);

    void dashboardService
      .fetchOrganizationDashboard({
        accessToken,
        organizationId,
        range,
        signal: controller.signal,
      })
      .then((payload) => {
        if (!controller.signal.aborted) {
          setData(payload);
          setIsLoading(false);
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'Unable to load organization dashboard.');
        setIsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [session?.access_token, activeOrganization?.id, range, reloadToken]);

  return {
    data,
    isLoading,
    error,
    range,
    setRange,
    refetch,
  };
}
