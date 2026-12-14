import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { AuthShell } from '../../components/auth/AuthShell';
import { useAuthSession } from '../../hooks/useAuthSession';
import { authService } from '../../services/authService';
import type { AppRouteId } from '../../types';
import { validateEmail } from '../../utilities/validation';

interface ForgotPasswordPageProps {
  onNavigate: (route: AppRouteId) => void;
}

export function ForgotPasswordPage({ onNavigate }: ForgotPasswordPageProps) {
  const { isConfigured } = useAuthSession();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const err = validateEmail(email);
    setEmailError(err);
    if (err) return;

    setSubmitting(true);
    try {
      const result = await authService.requestPasswordReset(email);
      if (!result.ok) {
        setFormError(result.message);
        return;
      }
      setSuccessMessage(result.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your work email and we will send a secure password recovery link."
      footer={
        <button
          type="button"
          onClick={() => onNavigate('login')}
          className="font-medium text-blue-400 hover:text-blue-300"
        >
          Back to sign in
        </button>
      }
    >
      {successMessage ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <p className="leading-relaxed">{successMessage}</p>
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
            <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-300">
              Work email
            </label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="ops@company.com"
              disabled={!isConfigured || submitting}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
            />
            {emailError && (
              <p role="alert" className="mt-1.5 text-xs text-rose-400">
                {emailError}
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={!isConfigured || submitting}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Sending reset link...' : 'Send reset link'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
