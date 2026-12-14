import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { cn } from '../../utilities/formatters';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary' | 'warning';
  isSubmitting?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  reasonRequired?: boolean;
  onConfirm: (reason?: string) => Promise<void> | void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  isSubmitting = false,
  reasonLabel,
  reasonPlaceholder,
  reasonRequired = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setValidationError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onCancel]);

  if (!open) return null;

  const handleConfirm = async () => {
    if (reasonLabel && reasonRequired && reason.trim().length < 3) {
      setValidationError('Please enter a brief reason (at least 3 characters).');
      return;
    }
    setValidationError(null);
    await onConfirm(reason.trim() || undefined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={() => !isSubmitting && onCancel()}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-md rounded-xl border border-slate-800 bg-[#0D1424] p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={cn(
                'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border',
                tone === 'danger'
                  ? 'border-rose-500/30 bg-rose-500/10 text-rose-400'
                  : tone === 'warning'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                    : 'border-blue-500/30 bg-blue-500/10 text-blue-400'
              )}
            >
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="confirm-dialog-title" className="text-base font-semibold text-slate-50">
                {title}
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{description}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {reasonLabel && (
          <div className="mt-4">
            <label
              htmlFor="confirm-dialog-reason"
              className="block text-xs font-medium text-slate-300"
            >
              {reasonLabel}
              {reasonRequired ? ' *' : ' (optional)'}
            </label>
            <input
              id="confirm-dialog-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder ?? 'Add context for audit log...'}
              disabled={isSubmitting}
              className="mt-1.5 h-10 w-full rounded-lg border border-slate-800 bg-[#070B14] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
            />
            {validationError && (
              <p className="mt-1.5 text-xs text-rose-400">{validationError}</p>
            )}
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="inline-flex h-10 items-center rounded-lg border border-slate-800 bg-[#070B14] px-4 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={isSubmitting}
            className={cn(
              'inline-flex h-10 items-center rounded-lg px-4 text-xs font-medium text-white transition-colors disabled:opacity-50',
              tone === 'danger'
                ? 'bg-rose-600 hover:bg-rose-500'
                : tone === 'warning'
                  ? 'bg-amber-600 hover:bg-amber-500'
                  : 'bg-blue-600 hover:bg-blue-500'
            )}
          >
            {isSubmitting ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
