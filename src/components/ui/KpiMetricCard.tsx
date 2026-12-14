import type { LucideIcon } from 'lucide-react';
import { cn } from '../../utilities/formatters';

interface KpiMetricCardProps {
  label: string;
  value: string;
  detail: string;
  icon?: LucideIcon;
  trendLabel?: string | null;
  trendTone?: 'positive' | 'negative' | 'neutral';
  accent?: 'blue' | 'violet' | 'emerald' | 'amber' | 'neutral';
  isLoading?: boolean;
  className?: string;
}

export function KpiMetricCard({
  label,
  value,
  detail,
  icon: Icon,
  trendLabel,
  trendTone = 'neutral',
  accent = 'neutral',
  isLoading = false,
  className,
}: KpiMetricCardProps) {
  if (isLoading) {
    return (
      <div
        role="status"
        aria-label={`Loading ${label}`}
        className={cn(
          'rounded-xl border border-slate-800/90 bg-[#0D1424] p-5',
          className
        )}
      >
        <div className="h-3.5 w-24 animate-pulse rounded bg-slate-800/90" />
        <div className="mt-3 h-7 w-20 animate-pulse rounded bg-slate-800/90" />
        <div className="mt-3 h-3 w-36 animate-pulse rounded bg-slate-800/70" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'rounded-xl border border-slate-800/90 bg-[#0D1424] p-5 transition-colors hover:border-slate-700/90',
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-slate-400">{label}</p>
        {Icon && (
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-[#131C31] text-slate-300 shrink-0">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        )}
      </div>

      <div className="mt-2.5 flex items-baseline justify-between gap-2">
        <p
          className={cn(
            'font-mono text-2xl font-semibold tracking-tight tabular-nums',
            accent === 'blue' && 'text-blue-400',
            accent === 'violet' && 'text-violet-400',
            accent === 'emerald' && 'text-emerald-400',
            accent === 'amber' && 'text-amber-400',
            accent === 'neutral' && 'text-slate-100'
          )}
        >
          {value}
        </p>
        {trendLabel && (
          <span
            className={cn(
              'font-mono text-xs font-medium tabular-nums',
              trendTone === 'positive' && 'text-emerald-400',
              trendTone === 'negative' && 'text-rose-400',
              trendTone === 'neutral' && 'text-slate-400'
            )}
          >
            {trendLabel}
          </span>
        )}
      </div>

      <p className="mt-2 text-xs text-slate-400">{detail}</p>
    </div>
  );
}
