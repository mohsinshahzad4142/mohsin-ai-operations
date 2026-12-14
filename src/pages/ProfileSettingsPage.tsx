import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Loader2, Shield } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { SurfaceCard } from '../components/ui/SurfaceCard';
import { useAuthSession } from '../hooks/useAuthSession';
import { organizationService, ROLE_DESCRIPTIONS } from '../services/organizationService';
import type { AppRouteId } from '../types';
import { formatDateTime } from '../utilities/formatters';
import { validateFullName, validateOptionalHttpUrl } from '../utilities/validation';

interface ProfileSettingsPageProps {
  onNavigate: (route: AppRouteId) => void;
}

export function ProfileSettingsPage({ onNavigate }: ProfileSettingsPageProps) {
  const {
    session,
    user,
    profile,
    activeOrganization,
    activeRole,
    memberships,
    refreshTenantContext,
  } = useAuthSession();

  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url ?? '');
  const [avatarPreviewFailed, setAvatarPreviewFailed] = useState(false);
  const [errors, setErrors] = useState<{ fullName?: string | null; avatarUrl?: string | null }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name);
      setAvatarUrl(profile.avatar_url ?? '');
      setAvatarPreviewFailed(false);
    }
  }, [profile]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitError(null);
    setSuccessMessage(null);

    const nameError = validateFullName(fullName);
    const urlError = validateOptionalHttpUrl(avatarUrl, 'Avatar URL');
    setErrors({ fullName: nameError, avatarUrl: urlError });
    if (nameError || urlError) return;

    if (!session?.access_token) {
      setSubmitError('Session expired. Please sign in again.');
      return;
    }

    setSaving(true);
    try {
      await organizationService.updateMyProfile(session.access_token, {
        fullName: fullName.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      await refreshTenantContext();
      setSuccessMessage('Profile updated successfully.');
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const initials = (fullName || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile Settings"
        description="Manage your operator identity, display avatar, and view your assigned organization roles."
        dataContextLabel="Settings · Account Profile"
        actions={
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C31] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Settings</span>
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <SurfaceCard
          title="Personal Details"
          subtitle="Update your display name and optional avatar URL"
          className="lg:col-span-2"
        >
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {submitError}
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{successMessage}</span>
              </div>
            )}

            <div className="flex items-center gap-4">
              {avatarUrl && !avatarPreviewFailed && !errors.avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={fullName || 'Profile avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarPreviewFailed(true)}
                  className="h-14 w-14 rounded-xl border border-slate-700 object-cover"
                />
              ) : (
                <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-slate-700 bg-blue-600/20 font-mono text-base font-semibold text-blue-300">
                  {initials}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-100">
                  {fullName || 'Workspace User'}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-400 truncate">
                  {profile?.email ?? user?.email ?? ''}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="profile-fullname" className="block text-xs font-medium text-slate-300">
                Full name
              </label>
              <input
                id="profile-fullname"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                disabled={saving}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
              />
              {errors.fullName && (
                <p role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.fullName}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="profile-email" className="block text-xs font-medium text-slate-300">
                Email address <span className="text-slate-500">(read-only)</span>
              </label>
              <input
                id="profile-email"
                type="email"
                value={profile?.email ?? user?.email ?? ''}
                readOnly
                disabled
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800/80 bg-[#0A101D] px-3.5 font-mono text-xs text-slate-400 cursor-not-allowed"
              />
            </div>

            <div>
              <label htmlFor="profile-avatar" className="block text-xs font-medium text-slate-300">
                Avatar image URL <span className="text-slate-500">(optional https://)</span>
              </label>
              <input
                id="profile-avatar"
                type="url"
                value={avatarUrl}
                onChange={(e) => {
                  setAvatarUrl(e.target.value);
                  setAvatarPreviewFailed(false);
                }}
                placeholder="https://example.com/avatar.jpg"
                disabled={saving}
                className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
              />
              {errors.avatarUrl && (
                <p role="alert" className="mt-1.5 text-xs text-rose-400">
                  {errors.avatarUrl}
                </p>
              )}
            </div>

            <div className="pt-1">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-xs font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>{saving ? 'Saving profile...' : 'Save profile changes'}</span>
              </button>
            </div>
          </form>
        </SurfaceCard>

        <SurfaceCard
          title="Organization Membership"
          subtitle="Role assignments are governed by organization Owners & Admins"
        >
          <div className="space-y-4 text-xs">
            <div className="rounded-lg border border-slate-800 bg-[#070B14] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Active Workspace</span>
                <span className="font-medium text-slate-100 truncate">
                  {activeOrganization?.name ?? 'None'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Assigned Role</span>
                <span className="font-mono font-semibold text-blue-400">
                  {activeRole ?? 'None'}
                </span>
              </div>
              {activeRole && (
                <p className="border-t border-slate-800/80 pt-2 text-[11px] leading-relaxed text-slate-400">
                  {ROLE_DESCRIPTIONS[activeRole]}
                </p>
              )}
            </div>

            <div className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-400">
              <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
              <span>
                Self-service role modification is blocked by PostgreSQL Row Level Security to
                prevent privilege escalation.
              </span>
            </div>

            {memberships.length > 0 && (
              <div className="border-t border-slate-800/80 pt-3">
                <p className="font-medium text-slate-300">All Memberships ({memberships.length})</p>
                <ul className="mt-2 divide-y divide-slate-800/70">
                  {memberships.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2 py-2">
                      <span className="truncate text-slate-200">
                        {m.organizations?.name ?? m.organization_id}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 shrink-0">
                        {m.role} · {formatDateTime(m.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              type="button"
              onClick={() => onNavigate('settings-organization')}
              className="w-full rounded-lg border border-slate-700 bg-[#131C31] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600"
            >
              Manage Organization Settings
            </button>
          </div>
        </SurfaceCard>
      </div>
    </div>
  );
}
