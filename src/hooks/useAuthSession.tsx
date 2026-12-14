import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { auditService } from '../services/auditService';
import { authService } from '../services/authService';
import { organizationService } from '../services/organizationService';
import type {
  Organization,
  OrganizationMembership,
  OrganizationRole,
  UserProfile,
} from '../types';

const ACTIVE_ORG_PREF_KEY = 'mohsin_ai_active_org_id';

interface AuthSessionContextValue {
  isConfigured: boolean;
  isLoading: boolean;
  isContextLoading: boolean;
  session: Session | null;
  user: { id: string; email: string } | null;
  profile: UserProfile | null;
  memberships: OrganizationMembership[];
  activeMembership: OrganizationMembership | null;
  activeOrganization: Organization | null;
  activeRole: OrganizationRole | null;
  isPasswordRecovery: boolean;
  sessionError: string | null;
  clearSessionError: () => void;
  switchOrganization: (organizationId: string) => void;
  refreshTenantContext: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthSessionContext = createContext<AuthSessionContextValue | null>(null);

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const [isLoading, setIsLoading] = useState<boolean>(isSupabaseConfigured);
  const [isContextLoading, setIsContextLoading] = useState<boolean>(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<OrganizationMembership[]>([]);
  const [preferredOrgId, setPreferredOrgId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return window.localStorage.getItem(ACTIVE_ORG_PREF_KEY) ?? '';
  });
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const latestRequestId = useRef(0);

  const loadTenantContext = useCallback(async (currentSession: Session | null) => {
    const requestId = ++latestRequestId.current;
    if (!currentSession?.access_token) {
      setProfile(null);
      setMemberships([]);
      setIsContextLoading(false);
      return;
    }

    setIsContextLoading(true);
    try {
      const context = await organizationService.fetchTenantContext(currentSession.access_token);
      if (latestRequestId.current !== requestId) return;
      setProfile(context.profile);
      setMemberships(context.memberships);
      setSessionError(null);
    } catch (err: unknown) {
      if (latestRequestId.current !== requestId) return;
      const msg = err instanceof Error ? err.message : 'Unable to load workspace session.';
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('invalid')) {
        void auditService.reportAuthEvent({
          eventType: 'AUTH_SESSION_EXPIRED',
          reason: 'token_verification_failed',
        });
        await authService.signOut();
        setSession(null);
        setProfile(null);
        setMemberships([]);
        setSessionError('Your session expired. Please sign in again.');
      } else {
        setSessionError(msg);
      }
    } finally {
      if (latestRequestId.current === requestId) {
        setIsContextLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setIsLoading(false);
      return;
    }

    let mounted = true;

    const bootstrap = async () => {
      try {
        const { data, error } = await client.auth.getSession();
        if (!mounted) return;
        if (error) {
          setSession(null);
          setSessionError('Session verification failed. Please sign in again.');
        } else {
          setSession(data.session);
          if (data.session) {
            await loadTenantContext(data.session);
          }
        }
      } finally {
        if (mounted) {
          setIsLoading(false);
        }
      }
    };

    void bootstrap();

    const { data: subscription } = client.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);

      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
        setProfile(null);
        setMemberships([]);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(ACTIVE_ORG_PREF_KEY);
        }
      }

      if (nextSession) {
        void loadTenantContext(nextSession);
      } else {
        setProfile(null);
        setMemberships([]);
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadTenantContext]);

  const refreshTenantContext = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;
    const { data } = await client.auth.getSession();
    setSession(data.session);
    await loadTenantContext(data.session);
  }, [loadTenantContext]);

  const activeMembership = useMemo(() => {
    if (memberships.length === 0) return null;
    const verifiedMatch = memberships.find((m) => m.organization_id === preferredOrgId);
    return verifiedMatch ?? memberships[0];
  }, [memberships, preferredOrgId]);

  const switchOrganization = useCallback(
    (organizationId: string) => {
      const exists = memberships.some((m) => m.organization_id === organizationId);
      if (!exists) return;
      setPreferredOrgId(organizationId);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ACTIVE_ORG_PREF_KEY, organizationId);
      }
    },
    [memberships]
  );

  const handleSignOut = useCallback(async () => {
    await authService.signOut({
      organizationId: activeMembership?.organization_id ?? null,
    });
    setSession(null);
    setProfile(null);
    setMemberships([]);
    setIsPasswordRecovery(false);
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(ACTIVE_ORG_PREF_KEY);
    }
  }, [activeMembership?.organization_id]);

  const value: AuthSessionContextValue = {
    isConfigured: isSupabaseConfigured,
    isLoading,
    isContextLoading,
    session,
    user: session?.user
      ? {
          id: session.user.id,
          email: session.user.email ?? '',
        }
      : null,
    profile,
    memberships,
    activeMembership,
    activeOrganization: activeMembership?.organizations ?? null,
    activeRole: activeMembership?.role ?? null,
    isPasswordRecovery,
    sessionError,
    clearSessionError: () => setSessionError(null),
    switchOrganization,
    refreshTenantContext,
    signOut: handleSignOut,
  };

  return <AuthSessionContext.Provider value={value}>{children}</AuthSessionContext.Provider>;
}

export function useAuthSession(): AuthSessionContextValue {
  const ctx = useContext(AuthSessionContext);
  if (!ctx) {
    throw new Error('useAuthSession must be used inside AuthSessionProvider.');
  }
  return ctx;
}
