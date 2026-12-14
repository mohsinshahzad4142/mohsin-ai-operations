import { useState, type FormEvent } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { AuthShell } from '../../components/auth/AuthShell';
import { PasswordInput } from '../../components/auth/PasswordInput';
import { useAuthSession } from '../../hooks/useAuthSession';
import { authService } from '../../services/authService';
import type { AppRouteId } from '../../types';
import { validatePassword } from '../../utilities/validation';

interface ResetPasswordPageProps {
  onNavigate: (route: AppRouteId, options?: { replace?: boolean }) => void;
}

export function ResetPasswordPage({ onNavigate }: ResetPasswordPageProps) {
  const { isConfigured, session } = useAuthSession();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    setSuccessMessage(null);

    const nextPassErr = validatePassword(password);
    const nextConfirmErr =
      confirmPassword !== password ? 'Passwords do not match.' : null;
    setPasswordError(nextPassErr);
    setConfirmError(nextConfirmErr);
    if (nextPassErr || nextConfirmErr) return;

    setSubmitting(true);
    try {
      const result = await authService.updatePassword(password);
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
      title="Set a new password"
      subtitle="Choose a strong password to regain access to your Mohsin AI Operations workspace."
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
            onClick={() => onNavigate('overview', { replace: true })}
            className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500"
          >
            Continue to Workspace
          </button>
        </div>
      ) : !session && isConfigured ? (
        <div className="space-y-4 text-xs text-slate-300">
          <p className="leading-relaxed text-slate-400">
            Open this page using the password recovery link sent to your email, or request a new
            link if your recovery session has expired.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('forgot-password')}
            className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-slate-700 bg-[#131C31] px-4 text-xs font-medium text-slate-200 hover:border-slate-600"
          >
            Request New Reset Link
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

          <PasswordInput
            label="New password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            placeholder="Enter new password"
            hint="Minimum 8 characters with at least one letter and one number."
            error={passwordError}
            disabled={!isConfigured || submitting}
          />

          <PasswordInput
            label="Confirm new password"
            value={confirmPassword}
            onChange={setConfirmPassword}
            autoComplete="new-password"
            placeholder="Confirm new password"
            error={confirmError}
            disabled={!isConfigured || submitting}
          />

          <button
            type="submit"
            disabled={!isConfigured || submitting}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>{submitting ? 'Updating password...' : 'Update password'}</span>
          </button>
        </form>
      )}
    </AuthShell>
  );
}
