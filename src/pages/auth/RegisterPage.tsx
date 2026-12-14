import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { AuthShell } from '../../components/auth/AuthShell';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { useAuthSession } from '../../hooks/useAuthSession';
import { authService } from '../../services/authService';
import type { AppRouteId } from '../../types';
import { validateEmail, validateFullName, validatePassword } from '../../utilities/validation';

interface RegisterPageProps {
  onNavigate: (route: AppRouteId, options?: { replace?: boolean }) => void;
}

export function RegisterPage({ onNavigate }: RegisterPageProps) {
  const { isConfigured, refreshTenantContext } = useAuthSession();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [errors, setErrors] = useState<{
    fullName?: string | null;
    email?: string | null;
    password?: string | null;
    confirmPassword?: string | null;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setConfirmationMessage(null);

    const nextErrors = {
      fullName: validateFullName(fullName),
      email: validateEmail(email),
      password: validatePassword(password),
      confirmPassword:
        confirmPassword !== password ? 'Passwords do not match.' : null,
    };
    setErrors(nextErrors);

    if (
      nextErrors.fullName ||
      nextErrors.email ||
      nextErrors.password ||
      nextErrors.confirmPassword
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await authService.signUp({
        fullName,
        email,
        password,
      });

      if (!result.ok) {
        setFormError(result.message);
        return;
      }

      if (result.requiresEmailConfirmation) {
        setConfirmationMessage(result.message);
        return;
      }

      await refreshTenantContext();
      onNavigate('onboarding', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Create your operator account"
      subtitle="Register with your work email to set up your organization workspace."
      footer={
        <span>
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="font-medium text-blue-400 hover:text-blue-300"
          >
            Sign in
          </button>
        </span>
      }
    >
      {confirmationMessage ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <p className="leading-relaxed">{confirmationMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('login')}
            className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-700 bg-[#131C31] px-4 text-xs font-medium text-slate-200 hover:border-slate-600"
          >
            Return to Sign In
          </button>
        </div>
      ) : (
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
            <label htmlFor="register-name" className="block text-xs font-medium text-slate-300">
              Full name
            </label>
            <input
              id="register-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
              placeholder="Mohsin Shahzad"
              disabled={!isConfigured || submitting}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
            />
            {errors.fullName && (
              <p role="alert" className="mt-1.5 text-xs text-rose-400">
                {errors.fullName}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="register-email" className="block text-xs font-medium text-slate-300">
              Work email
            </label>
            <input
              id="register-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="ops@company.com"
              disabled={!isConfigured || submitting}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
            />
            {errors.email && (
              <p role="alert" className="mt-1.5 text-xs text-rose-400">
                {errors.email}
              </p>
            )}
          </div>

          <PasswordInput
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            placeholder="Create a strong password"
            hint="Minimum 8 characters with at least one letter and one number."
            error={errors.password}
            disabled={!isConfigured || submitting}
          />

          <PasswordInput
            label="Confirm password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            placeholder="Re-enter your password"
            error={errors.confirmPassword}
            disabled={!isConfigured || submitting}
          />

          <button
            type="submit"
            disabled={!isConfigured || submitting}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Creating account...' : 'Create account'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
