import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../utilities/formatters';

interface PasswordInputProps {
  label: string;
  value: string;
  onChange: (nextValue: string) => void;
  autoComplete?: string;
  placeholder?: string;
  error?: string | null;
  disabled?: boolean;
  hint?: string;
}

export function PasswordInput({
  label,
  value,
  onChange,
  autoComplete = 'current-password',
  placeholder = 'Enter your password',
  error,
  disabled = false,
  hint,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;

  return (
    <div>
      <label htmlFor={inputId} className="block text-xs font-medium text-slate-300">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : hint ? hintId : undefined}
          className={cn(
            'h-10 w-full rounded-lg border bg-[#070B14] pl-3.5 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-50',
            error
              ? 'border-rose-500/70 focus:border-rose-400'
              : 'border-slate-800 focus:border-blue-500'
          )}
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          disabled={disabled}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800/70 hover:text-slate-200 focus-visible:outline-2 focus-visible:outline-blue-500"
        >
          {visible ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>
      {hint && !error && (
        <p id={hintId} className="mt-1.5 text-[11px] text-slate-500">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}
