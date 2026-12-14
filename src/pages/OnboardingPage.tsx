import { useState, type FormEvent } from 'react';
import { Building2, Loader2, LogOut } from 'lucide-react';
import { AuthShell } from '../components/auth/AuthShell';
import { useAuthSession } from '../hooks/useAuthSession';
import { BUSINESS_TYPES, organizationService } from '../services/organizationService';
import type { AppRouteId, BusinessType } from '../types';
import { validateOptionalHttpUrl, validateOrganizationName } from '../utilities/validation';

interface OnboardingPageProps {
  onNavigate: (route: AppRouteId, options?: { replace?: boolean }) => void;
}

export function OnboardingPage({ onNavigate }: OnboardingPageProps) {
  const { session, user, memberships, refreshTenantContext, switchOrganization, signOut } =
    useAuthSession();
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('Distributor');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<{ name?: string | null; website?: string | null }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const nameError = validateOrganizationName(name);
    const websiteError = validateOptionalHttpUrl(website, 'Website URL');
    setErrors({ name: nameError, website: websiteError });
    if (nameError || websiteError) return;

    if (!session?.access_token) {
      setFormError('Your session is missing or expired. Please sign in again.');
      return;
    }

    setSubmitting(true);
    try {
      const { organization } = await organizationService.createOrganization(
        session.access_token,
        {
          name: name.trim(),
          businessType,
          website: website.trim() || undefined,
        }
      );

      await refreshTenantContext();
      switchOrganization(organization.id);
      onNavigate('overview', { replace: true });
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to create your organization.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Set up your business organization"
      subtitle={`Signed in as ${user?.email ?? 'authenticated user'}. Create an isolated tenant workspace to continue.`}
      footer={
        <div className="flex items-center justify-center gap-4">
          {memberships.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className="font-medium text-blue-400 hover:text-blue-300"
            >
              Return to workspace
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void signOut().then(() => onNavigate('login', { replace: true }));
            }}
            className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      }
    >
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {formError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {formError}
          </div>
        )}

        <div>
          <label htmlFor="org-name" className="block text-xs font-medium text-slate-300">
            Organization name
          </label>
          <input
            id="org-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Meridian Wholesale Distribution"
            disabled={submitting}
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
          {errors.name && (
            <p role="alert" className="mt-1.5 text-xs text-rose-400">
              {errors.name}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="org-business-type" className="block text-xs font-medium text-slate-300">
            Business type
          </label>
          <select
            id="org-business-type"
            value={businessType}
            onChange={(e) => setBusinessType(e.target.value as BusinessType)}
            disabled={submitting}
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          >
            {BUSINESS_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="org-website" className="block text-xs font-medium text-slate-300">
            Business website <span className="text-slate-500">(optional)</span>
          </label>
          <input
            id="org-website"
            type="url"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            placeholder="https://meridian-supply.com"
            disabled={submitting}
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
          {errors.website && (
            <p role="alert" className="mt-1.5 text-xs text-rose-400">
              {errors.website}
            </p>
          )}
        </div>

        <div className="rounded-lg border border-slate-800 bg-[#070B14] px-3.5 py-3 text-xs text-slate-400">
          <div className="flex items-center gap-2 font-medium text-slate-200">
            <Building2 className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
            <span>Initial Role Assignment: Owner</span>
          </div>
          <p className="mt-1 leading-relaxed">
            You will be provisioned as the workspace Owner with full multi-tenant isolation.
          </p>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Creating organization...' : 'Complete onboarding'}</span>
        </button>
      </form>
    </AuthShell>
  );
}
