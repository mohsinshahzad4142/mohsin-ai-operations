import { useCallback, useEffect, useState } from 'react';
import type { AppRouteId, NavDestination, RouteParams } from '../types';
import {
  NAV_DESTINATIONS,
  buildPathForRoute,
  resolveRouteFromLocation,
  type ResolvedLocation,
} from '../utilities/navigationConfig';

function readLocationFromBrowser(): ResolvedLocation {
  if (typeof window === 'undefined') {
    return { routeId: 'overview', params: {} };
  }
  return resolveRouteFromLocation(window.location.pathname, window.location.hash);
}

export interface NavigateOptions {
  replace?: boolean;
  params?: RouteParams;
}

export function useNavigation() {
  const [locationState, setLocationState] = useState<ResolvedLocation>(() =>
    readLocationFromBrowser()
  );

  useEffect(() => {
    const syncRoute = () => {
      setLocationState(readLocationFromBrowser());
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  const navigateTo = useCallback((routeId: AppRouteId, options?: NavigateOptions) => {
    const params = options?.params ?? {};
    const targetPath = buildPathForRoute(routeId, params);
    setLocationState({ routeId, params });

    if (typeof window !== 'undefined') {
      const currentPath =
        window.location.pathname === '/' ? '/' : window.location.pathname.replace(/\/+$/, '');
      if (currentPath !== targetPath || window.location.hash) {
        if (options?.replace) {
          window.history.replaceState(null, '', targetPath);
        } else {
          window.history.pushState(null, '', targetPath);
        }
      }
    }
  }, []);

  const activeDestination: NavDestination =
    NAV_DESTINATIONS.find((item) => item.id === locationState.routeId) ?? NAV_DESTINATIONS[0];

  return {
    activeRoute: locationState.routeId,
    routeParams: locationState.params,
    activeDestination,
    navigateTo,
  };
}
