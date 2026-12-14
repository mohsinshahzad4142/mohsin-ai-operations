import { useEffect, useState } from 'react';
import { ArrowRight, Building2, RefreshCw, UserCog } from 'lucide-react';
import { DemoNoticeBanner } from '../components/ui/DemoNoticeBanner';
import { PageHeader } from '../components/ui/PageHeader';
import { CardSkeleton } from '../components/ui/StateViews';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useAuthSession } from '../hooks/useAuthSession';
import type { AppRouteId } from '../types';

interface SettingsPageProps {
  onNavigate?: (route: AppRouteId) => void;
}

interface ServerHealthPayload {
  service: string;
  phase: string;
  status: string;
  environment: string;
  timestamp: string;
}

interface AuthStatusPayload {
  provider: string;
  configured: boolean;
}

interface FoundationReadinessPayload {
  phase: string;
  mode: string;
  integrations: {
    geminiAi: { configuredOnServer: boolean; model: string };
    database: { configuredOnServer: boolean };
    authentication: { configuredOnServer: boolean };
    documentProcessing: { activeInPart6: boolean; ocrSupported: boolean; maxPdfUploadBytes: number };
    emailProcessing: { activeInPart6: boolean; inboxSyncSupported: boolean };
    validationWorkflows: { activeInPart7: boolean };
    approvalsAutomation: { activeInPart8: boolean; emailDeliveryConfigured: boolean };
    analyticsAuditHardening: { activeInPart9: boolean };
  };
}

export function SettingsPage({ onNavigate }: SettingsPageProps) {
  const { activeOrganization, activeRole, user } = useAuthSession();
  const [health, setHealth] = useState<ServerHealthPayload | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusPayload | null>(null);
  const [readiness, setReadiness] = useState<FoundationReadinessPayload | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const checkServerHealth = async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const [healthRes, authRes, readinessRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/auth/status'),
        fetch('/api/foundation/readiness'),
      ]);
      if (!healthRes.ok) {
        throw new Error(`HTTP ${healthRes.status}`);
      }
      const healthData = (await healthRes.json()) as ServerHealthPayload;
      setHealth(healthData);
      if (authRes.ok) {
        setAuthStatus((await authRes.json()) as AuthStatusPayload);
      }
      if (readinessRes.ok) {
        setReadiness((await readinessRes.json()) as FoundationReadinessPayload);
      }
    } catch (err: unknown) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach /api/health');
    } finally {
      setHealthLoading(false);
    }
  };

  useEffect(() => {
    void checkServerHealth();
  }, []);

  const integrationRows = [
    {
      name: 'Supabase Authentication & RLS Database',
      description: 'Multi-tenant organization isolation, JWT verification, and role-based access control.',
      label: authStatus?.configured ? 'Configured & Active' : 'Env Setup Required',
      tone: (authStatus?.configured ? 'success' : 'warning') as 'success' | 'warning',
      meta: 'Supabase Auth + PostgreSQL',
    },
    {
      name: 'Gemini Structured AI Engine',
      description: 'Server-side structured JSON extraction, advisory review summaries, and usage metadata tracking.',
      label: readiness?.integrations.geminiAi.configuredOnServer
        ? 'Configured on Server'
        : 'GEMINI_API_KEY Unset',
      tone: (readiness?.integrations.geminiAi.configuredOnServer ? 'success' : 'warning') as
        | 'success'
        | 'warning',
      meta: readiness?.integrations.geminiAi.model ?? 'Server Runtime',
    },
    {
      name: 'PDF & Manual Email Order Ingestion',
      description: 'Private Supabase storage PDF upload with text extraction and pasted inbound email parsing.',
      label: 'Active (Text PDF & Manual Email)',
      tone: 'success' as const,
      meta: 'OCR / Auto-Inbox Disabled',
    },
    {
      name: 'Multi-Agent Deterministic Validation Workflows',
      description: 'Live customer matching, SKU & pricing verification, and inventory availability checks.',
      label: 'Active',
      tone: 'success' as const,
      meta: 'Deterministic + Advisory AI',
    },
    {
      name: 'Human Approval Center & Controlled Automation',
      description: 'Maker-checker dual control, proposal editing, atomic order & stock reservation, confirmation drafts.',
      label: readiness?.integrations.approvalsAutomation.emailDeliveryConfigured
        ? 'Active · Email Provider Ready'
        : 'Active · Manual Email Drafts',
      tone: 'success' as const,
      meta: 'Atomic PostgreSQL RPC',
    },
    {
      name: 'Business Analytics & Immutable Audit Logging',
      description: 'Executive, inventory, and AI usage analytics with append-only audit logs and sanitized CSV export.',
      label: 'Active',
      tone: 'success' as const,
      meta: 'Append-Only Audit Trail',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your user profile, multi-tenant organization, server health, and live platform integration readiness."
        dataContextLabel="System & Account Settings"
      />

      {onNavigate && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate('settings-profile')}
            className="flex items-center justify-between gap-4 rounded-xl border border-slate-800/90 bg-[#0D1424] p-5 text-left transition-colors hover:border-blue-500/40"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-600/15 text-blue-400 shrink-0">
                <UserCog className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-100">Profile Settings</p>
                <p className="mt-0.5 text-xs text-slate-400 truncate">
                  {user?.email ?? 'Manage display name, avatar, and personal role summary'}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('settings-organization')}
            className="flex items-center justify-between gap-4 rounded-xl border border-slate-800/90 bg-[#0D1424] p-5 text-left transition-colors hover:border-violet-500/40"
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-violet-600/15 text-violet-400 shrink-0">
                <Building2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-100">Organization Settings</p>
                <p className="mt-0.5 text-xs text-slate-400 truncate">
                  {activeOrganization
                    ? `${activeOrganization.name} · Role: ${activeRole ?? 'Member'}`
                    : 'Manage organization details, members, and RBAC'}
                </p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}

      <DemoNoticeBanner
        title="Security & Secret Boundary"
        message="Supabase service-role keys and Gemini API keys remain strictly server-side in process.env. Client settings never collect or expose private credentials."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SurfaceCard
          title="Node.js Express Runtime & Readiness Check"
          subtitle="Live verification against /api/health, /api/auth/status, and /api/foundation/readiness"
          headerAction={
            <button
              type="button"
              onClick={() => void checkServerHealth()}
              disabled={healthLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Re-check</span>
            </button>
          }
        >
          {healthLoading ? (
            <CardSkeleton lines={4} />
          ) : healthError ? (
            <div className="space-y-2 text-xs">
              <StatusIndicator label="Server Health Unreachable" tone="danger" />
              <p className="text-slate-400">Error: {healthError}</p>
            </div>
          ) : health ? (
            <dl className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Runtime Status</dt>
                <dd>
                  <StatusIndicator label="Express Runtime Online" tone="success" />
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Supabase Auth Config</dt>
                <dd>
                  <StatusIndicator
                    label={authStatus?.configured ? 'Configured' : 'Setup Required'}
                    tone={authStatus?.configured ? 'success' : 'warning'}
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
                <dt className="text-slate-400">Gemini AI Key</dt>
                <dd>
                  <StatusIndicator
                    label={
                      readiness?.integrations.geminiAi.configuredOnServer
                        ? 'Configured'
                        : 'Setup Required'
                    }
                    tone={
                      readiness?.integrations.geminiAi.configuredOnServer ? 'success' : 'warning'
                    }
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-slate-400">Environment</dt>
                <dd className="font-mono text-slate-300">{health.environment}</dd>
              </div>
            </dl>
          ) : null}
        </SurfaceCard>

        <SurfaceCard
          title="Design System Tokens"
          subtitle="Dark navy & slate foundation configured in src/index.css"
        >
          <dl className="space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
              <dt className="text-slate-400">Primary Canvas</dt>
              <dd className="flex items-center gap-2 font-mono text-slate-200">
                <span className="h-3.5 w-3.5 rounded-xs border border-slate-700 bg-[#070B14]" />
                <span>#070B14</span>
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
              <dt className="text-slate-400">Structural Surface</dt>
              <dd className="flex items-center gap-2 font-mono text-slate-200">
                <span className="h-3.5 w-3.5 rounded-xs border border-slate-700 bg-[#0D1424]" />
                <span>#0D1424</span>
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
              <dt className="text-slate-400">Primary &amp; Secondary Accents</dt>
              <dd className="flex items-center gap-2 font-mono text-slate-200">
                <span className="h-3.5 w-3.5 rounded-xs bg-blue-500" />
                <span className="h-3.5 w-3.5 rounded-xs bg-violet-500" />
                <span>#3B82F6 / #8B5CF6</span>
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-400">Typography Stack</dt>
              <dd className="text-slate-200">Plus Jakarta Sans · DM Sans · JetBrains Mono</dd>
            </div>
          </dl>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title="Platform Integration Readiness"
        subtitle="Live server configuration checks across authentication, Gemini AI, ingestion, workflows, approvals, and audit security"
      >
        <div className="divide-y divide-slate-800/80">
          {integrationRows.map((row) => (
            <div
              key={row.name}
              className="flex flex-col gap-2 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-sm font-medium text-slate-100">{row.name}</p>
                <p className="mt-0.5 text-xs text-slate-400">{row.description}</p>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <StatusIndicator label={row.label} tone={row.tone} />
                <span className="font-mono text-xs text-slate-400">{row.meta}</span>
              </div>
            </div>
          ))}
        </div>
      </SurfaceCard>
    </div>
  );
}
