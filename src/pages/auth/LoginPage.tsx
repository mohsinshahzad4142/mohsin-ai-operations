import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthShell } from '../../components/auth/AuthShell';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { useAuthSession } from '../../hooks/useAuthSession';
import { authService } from '../../services/authService';
import type { AppRouteId } from '../../types';
import { validateEmail } from '../../utilities/validation';

interface LoginPageProps {
  onNavigate: (route: AppRouteId, options?: { replace?: boolean }) => void;
}

export function LoginPage({ onNavigate }: LoginPageProps) {
  const { isConfigured, sessionError, clearSessionError, refreshTenantContext } = useAuthSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(sessionError);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    clearSessionError();
    setFormError(null);

    const nextEmailError = validateEmail(email);
    const nextPasswordError = password ? null : 'Password is required.';
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);

    if (nextEmailError || nextPasswordError) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await authService.signIn({ email, password });
      if (!result.ok) {
        setFormError(result.message);
        return;
      }

      await refreshTenantContext();
      onNavigate('overview', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to your workspace"
      subtitle="Access your organization's B2B order automation, inventory validation, and approval queues."
      footer={
        <span>
          New to Mohsin AI Operations?{' '}
          <button
            type="button"
            onClick={() => onNavigate('register')}
            className="font-medium text-blue-400 hover:text-blue-300"
          >
            Create an account
          </button>
        </span>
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
          <label htmlFor="login-email" className="block text-xs font-medium text-slate-300">
            Work email
          </label>
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="ops@company.com"
            disabled={!isConfigured || submitting}
            aria-invalid={Boolean(emailError)}
            className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
          />
          {emailError && (
            <p role="alert" className="mt-1.5 text-xs text-rose-400">
              {emailError}
            </p>
          )}
        </div>

        <PasswordInput
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          error={passwordError}
          disabled={!isConfigured || submitting}
        />

        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => onNavigate('forgot-password')}
            className="text-xs font-medium text-blue-400 hover:text-blue-300"
          >
            Forgot password?
          </button>
        </div>

        <button
          type="submit"
          disabled={!isConfigured || submitting}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
        </button>
      </form>
    </AuthShell>
  );
}
