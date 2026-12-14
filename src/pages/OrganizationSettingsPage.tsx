import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Plus, ShieldCheck } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useAuthSession } from '../hooks/useAuthSession';
import {
  BUSINESS_TYPES,
  canManageOrganization,
  organizationService,
  ROLE_DESCRIPTIONS,
} from '../services/organizationService';
import type {
  AppRouteId,
  BusinessType,
  OrganizationInvitationFoundation,
  OrganizationMemberDetail,
  OrganizationRole,
} from '../types';
import { formatDateTime } from '../utilities/formatters';
import { validateOptionalHttpUrl, validateOrganizationName } from '../utilities/validation';

interface OrganizationSettingsPageProps {
  onNavigate: (route: AppRouteId) => void;
}

export function OrganizationSettingsPage({ onNavigate }: OrganizationSettingsPageProps) {
  const {
    session,
    activeOrganization,
    activeRole,
    memberships,
    switchOrganization,
    refreshTenantContext,
  } = useAuthSession();

  const canEdit = canManageOrganization(activeRole);

  const [name, setName] = useState(activeOrganization?.name ?? '');
  const [businessType, setBusinessType] = useState<BusinessType>(
    activeOrganization?.business_type ?? 'Distributor'
  );
  const [website, setWebsite] = useState(activeOrganization?.website ?? '');
  const [errors, setErrors] = useState<{ name?: string | null; website?: string | null }>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [members, setMembers] = useState<OrganizationMemberDetail[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitationFoundation[]>([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);

  useEffect(() => {
    if (activeOrganization) {
      setName(activeOrganization.name);
      setBusinessType(activeOrganization.business_type);
      setWebsite(activeOrganization.website ?? '');
      setSaveError(null);
      setSaveSuccess(null);
    }
  }, [activeOrganization]);

  const loadOrganizationDirectory = useCallback(async () => {
    if (!session?.access_token || !activeOrganization?.id) {
      setMembersLoading(false);
      return;
    }

    setMembersLoading(true);
    setMembersError(null);
    try {
      const membersRes = await organizationService.listOrganizationMembers(
        session.access_token,
        activeOrganization.id
      );
      setMembers(membersRes.members);

      if (canManageOrganization(membersRes.callerRole)) {
        const invRes = await organizationService.listOrganizationInvitations(
          session.access_token,
          activeOrganization.id
        );
        setInvitations(invRes.invitations);
      } else {
        setInvitations([]);
      }
    } catch (err: unknown) {
      setMembersError(err instanceof Error ? err.message : 'Unable to load organization roster.');
    } finally {
      setMembersLoading(false);
    }
  }, [session?.access_token, activeOrganization?.id]);

  useEffect(() => {
    void loadOrganizationDirectory();
  }, [loadOrganizationDirectory]);

  const handleSaveOrganization = async (event: FormEvent) => {
    event.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    if (!canEdit || !activeOrganization || !session?.access_token) return;

    const nameError = validateOrganizationName(name);
    const websiteError = validateOptionalHttpUrl(website, 'Website URL');
    setErrors({ name: nameError, website: websiteError });
    if (nameError || websiteError) return;

    setSaving(true);
    try {
      await organizationService.updateOrganization(
        session.access_token,
        activeOrganization.id,
        {
          name: name.trim(),
          businessType,
          website: website.trim() || undefined,
        }
      );
      await refreshTenantContext();
      setSaveSuccess('Organization profile updated.');
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : 'Unable to update organization.');
    } finally {
      setSaving(false);
    }
  };

  const memberColumns: Array<DataTableColumn<OrganizationMemberDetail>> = [
    {
      key: 'member',
      header: 'Member',
      render: (row) => (
        <div>
          <p className="text-sm font-medium text-slate-100">
            {row.profiles?.full_name || 'Operator'}
          </p>
          <p className="mt-0.5 font-mono text-xs text-slate-400">
            {row.profiles?.email ?? row.user_id}
          </p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (row) => (
        <span className="font-mono text-xs font-medium text-blue-300">{row.role}</span>
      ),
    },
    {
      key: 'joined',
      header: 'Member Since',
      align: 'right',
      render: (row) => (
        <span className="font-mono text-xs text-slate-400">{formatDateTime(row.created_at)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Settings"
        description="Manage tenant organization details, role-based membership access, and invitation readiness."
        dataContextLabel={`Tenant · ${activeOrganization?.name ?? 'Organization'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('onboarding')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Organization</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        }
      />

      {memberships.length > 1 && (
        <SurfaceCard title="Active Organization Switcher" subtitle="Switch between organizations you belong to">
          <div className="flex flex-wrap gap-2">
            {memberships.map((m) => {
              const isCurrent = m.organization_id === activeOrganization?.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => switchOrganization(m.organization_id)}
                  className={
                    isCurrent
                      ? 'rounded-lg border border-blue-500/40 bg-blue-600/20 px-3.5 py-2 text-xs font-medium text-blue-200'
                      : 'rounded-lg border border-slate-800 bg-[#070B14] px-3.5 py-2 text-xs font-medium text-slate-300 hover:border-slate-700'
                  }
                >
                  {m.organizations?.name ?? m.organization_id} · {m.role}
                </button>
              );
            })}
          </div>
        </SurfaceCard>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SurfaceCard
          title="Organization Profile"
          subtitle={
            canEdit
              ? `Slug: ${activeOrganization?.slug ?? ''} · Editable by Owners & Admins`
              : `Read-only view · Your role (${activeRole ?? 'Member'}) cannot modify organization settings`
          }
          className="lg:col-span-2"
        >
          <form onSubmit={(e) => void handleSaveOrganization(e)} noValidate className="space-y-4">
            {saveError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {saveError}
              </div>
            )}

            {saveSuccess && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{saveSuccess}</span>
              </div>
            )}

            <div>
              <label htmlFor="org-edit-name" className="block text-xs font-medium text-slate-300">
                Organization name
              </label>
              <input
                id="org-edit-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!canEdit || saving}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
              />
              {errors.name && (
                <p role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.name}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="org-edit-type" className="block text-xs font-medium text-slate-300">
                  Business type
                </label>
                <select
                  id="org-edit-type"
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                  disabled={!canEdit || saving}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-60"
                >
                  {BUSINESS_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="org-edit-website" className="block text-xs font-medium text-slate-300">
                  Website
                </label>
                <input
                  id="org-edit-website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://company.com"
                  disabled={!canEdit || saving}
                  className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-60"
                />
                {errors.website && (
                  <p role="alert" className="mt-1.5 text-xs text-rose-400">
                    {errors.website}
                  </p>
                )}
              </div>
            </div>

            {canEdit && (
              <div className="pt-1">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  <span>{saving ? 'Saving...' : 'Save organization changes'}</span>
                </button>
              </div>
            )}
          </form>
        </SurfaceCard>

        <SurfaceCard title="Role Permissions" subtitle="Multi-tenant RBAC hierarchy">
          <ul className="divide-y divide-slate-800/80 text-xs">
            {(['Owner', 'Admin', 'Manager', 'Member'] as OrganizationRole[]).map((role) => (
              <li key={role} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-100">{role}</span>
                  {activeRole === role && (
                    <span className="text-[11px] font-medium text-blue-400">Your role</span>
                  )}
                </div>
                <p className="mt-1 leading-relaxed text-slate-400">{ROLE_DESCRIPTIONS[role]}</p>
              </li>
            ))}
          </ul>
        </SurfaceCard>
      </div>

      <SurfaceCard
        title="Organization Members"
        subtitle="Verified members with access to this organization via PostgreSQL RLS"
        noPadding
      >
        {membersError ? (
          <div className="p-5 text-xs text-rose-300">{membersError}</div>
        ) : (
          <DataTable
            columns={memberColumns}
            rows={members}
            rowKey={(row) => row.id}
            isLoading={membersLoading}
            emptyTitle="No members returned"
            emptyDescription="Verified organization members will appear here."
          />
        )}
      </SurfaceCard>

      <SurfaceCard
        title="Team Invitations Foundation"
        subtitle="Schema and RLS policies prepared in organization_invitations (email delivery scheduled for a later phase)"
        headerAction={<StatusIndicator label="Schema Ready" tone="info" />}
      >
        {canEdit ? (
          invitations.length === 0 ? (
            <p className="text-xs text-slate-400">
              No pending invitations in <code className="font-mono text-slate-200">organization_invitations</code>.
              Interactive invitation dispatch and email notifications will be enabled in a future phase.
            </p>
          ) : (
            <ul className="divide-y divide-slate-800/80 text-xs">
              {invitations.map((inv) => (
                <li key={inv.id} className="flex items-center justify-between py-2.5">
                  <span className="font-mono text-slate-200">{inv.email}</span>
                  <span className="text-slate-400">
                    {inv.role} · {inv.status}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 text-slate-500 shrink-0" aria-hidden="true" />
            <span>Only Owners and Admins can view or manage organization invitations.</span>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
