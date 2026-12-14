import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { isSupabaseConfigured } from '../../lib/supabaseClient';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col justify-center px-4 py-10 sm:px-6">
      <div className="mx-auto w-full max-w-md">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-sm shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="h-4.5 w-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden="true"
            >
              <path d="M4 17V7l8 5 8-5v10" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12 12v8" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <p className="font-display text-sm font-semibold tracking-tight text-slate-100">
              Mohsin AI Operations
            </p>
            <p className="text-xs text-slate-400">Multi-Tenant B2B Operations Platform</p>
          </div>
        </div>

        {!isSupabaseConfigured && (
          <div
            role="status"
            className="mt-6 rounded-xl border border-amber-500/35 bg-amber-500/[0.07] p-4 text-xs text-slate-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div className="space-y-1.5">
                <p className="font-semibold text-amber-200">Supabase Auth Setup Required</p>
                <p className="leading-relaxed text-slate-300">
                  Configure <code className="font-mono text-amber-200">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono text-amber-200">VITE_SUPABASE_ANON_KEY</code> (or{' '}
                  <code className="font-mono text-amber-200">NEXT_PUBLIC_SUPABASE_*</code>) in your
                  environment, then run the SQL migrations in{' '}
                  <code className="font-mono text-slate-200">supabase/migrations/</code>.
                </p>
              </div>
            </div>
          </div>
        )}

        <section className="mt-6 rounded-xl border border-slate-800/90 bg-[#0D1424] p-6 sm:p-7 shadow-[0_4px_24px_rgba(0,0,0,0.45)]">
          <header className="mb-6">
            <h1 className="text-xl font-semibold tracking-tight text-slate-50">{title}</h1>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{subtitle}</p>
          </header>

          {children}
        </section>

        {footer && <div className="mt-5 text-center text-xs text-slate-400">{footer}</div>}
      </div>
    </div>
  );
}
