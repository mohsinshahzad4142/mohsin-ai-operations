import type { ReactNode } from 'react';
import { cn } from '../../utilities/formatters';

interface SurfaceCardProps {
  title?: string;
  subtitle?: string;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}

export function SurfaceCard({
  title,
  subtitle,
  headerAction,
  children,
  className,
  noPadding = false,
}: SurfaceCardProps) {
  const hasHeader = Boolean(title || subtitle || headerAction);

  return (
    <section
      className={cn(
        'rounded-xl border border-slate-800/90 bg-[#0D1424] shadow-[0_1px_2px_rgba(0,0,0,0.35)]',
        className
      )}
    >
      {hasHeader && (
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-5 py-4">
          <div className="min-w-0">
            {title && (
              <h2 className="text-base font-semibold tracking-tight text-slate-100">{title}</h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          {headerAction && <div className="shrink-0">{headerAction}</div>}
        </header>
      )}
      <div className={cn(!noPadding && 'p-5')}>{children}</div>
    </section>
  );
}
