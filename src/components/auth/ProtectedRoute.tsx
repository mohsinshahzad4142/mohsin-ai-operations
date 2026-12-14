import { useEffect, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuthSession } from '../../hooks/useAuthSession';
import type { AppRouteId } from '../../types';
import { CardSkeleton } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';

interface ProtectedRouteProps {
  children: ReactNode;
  requireOrganization?: boolean;
  onNavigate: (route: AppRouteId, options?: { replace?: boolean }) => void;
}

export function ProtectedRoute({
  children,
  requireOrganization = true,
  onNavigate,
}: ProtectedRouteProps) {
  const {
    isConfigured,
    isLoading,
    isContextLoading,
    session,
    memberships,
    sessionError,
  } = useAuthSession();

  useEffect(() => {
    if (isLoading || isContextLoading) return;
    if (!isConfigured) return;

    if (!session) {
      onNavigate('login', { replace: true });
      return;
    }

    if (requireOrganization && memberships.length === 0) {
      onNavigate('onboarding', { replace: true });
    }
  }, [
    isConfigured,
    isLoading,
    isContextLoading,
    session,
    requireOrganization,
    memberships.length,
    onNavigate,
  ]);

  if (isLoading || (session && isContextLoading)) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center px-4">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 text-blue-400" aria-hidden="true" />
            <span>Verifying workspace session and organization membership...</span>
          </div>
          <SurfaceCard>
            <CardSkeleton lines={4} />
          </SurfaceCard>
        </div>
      </div>
    );
  }

  if (!isConfigured) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-lg">
          <SurfaceCard
            title="Authentication Configuration Required"
            subtitle="Protected workspace routes require Supabase Auth credentials"
          >
            <div className="space-y-4 text-xs leading-relaxed text-slate-300">
              <p>
                Mohsin AI Operations enforces authenticated multi-tenant access across dashboard
                routes. No fake sign-in bypass is permitted.
              </p>
              <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3.5 font-mono text-[11px] text-slate-300 space-y-1">
                <p>VITE_SUPABASE_URL=https://your-project-ref.supabase.co</p>
                <p>VITE_SUPABASE_ANON_KEY=your-supabase-anon-key</p>
              </div>
              <p className="text-slate-400">
                Once configured, apply the SQL migrations in{' '}
                <code className="font-mono text-slate-200">supabase/migrations/</code> to enable
                user profiles, organizations, and PostgreSQL Row Level Security.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
                >
                  Open Sign In Page
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('register')}
                  className="rounded-lg border border-slate-700 bg-[#131C31] px-4 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
                >
                  Open Registration Page
                </button>
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center px-4">
        <div className="w-full max-w-md">
          <SurfaceCard title="Sign in required">
            <p className="text-xs text-slate-400">
              {sessionError ?? 'Redirecting to sign in...'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('login', { replace: true })}
              className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
            >
              Continue to Sign In
            </button>
          </SurfaceCard>
        </div>
      </div>
    );
  }

  if (requireOrganization && memberships.length === 0) {
    return null;
  }

  return <>{children}</>;
}
