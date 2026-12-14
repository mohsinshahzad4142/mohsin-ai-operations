import type { ReactNode } from 'react';
import type { ViewDataState } from '../../hooks/useDemoViewMode';
import { cn } from '../../utilities/formatters';

interface PageHeaderProps {
  title: string;
  description: string;
  dataContextLabel?: string;
  viewState?: ViewDataState;
  onViewStateChange?: (next: ViewDataState) => void;
  actions?: ReactNode;
}

const VIEW_STATES: Array<{ id: ViewDataState; label: string }> = [
  { id: 'populated', label: 'Demo Data' },
  { id: 'loading', label: 'Loading' },
  { id: 'empty', label: 'Empty' },
];

export function PageHeader({
  title,
  description,
  dataContextLabel = 'Part 1 Foundation · Demo Workspace Data',
  viewState,
  onViewStateChange,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-800/80 pb-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{dataContextLabel}</span>
        </div>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-50 sm:text-[26px]">
          {title}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">{description}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 shrink-0">
        {viewState && onViewStateChange && (
          <div
            className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0D1424] p-1"
            role="group"
            aria-label="Preview view state"
          >
            {VIEW_STATES.map((item) => {
              const active = viewState === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onViewStateChange(item.id)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500',
                    active
                      ? 'bg-[#17233B] text-blue-300 shadow-xs'
                      : 'text-slate-400 hover:text-slate-200'
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
        {actions}
      </div>
    </div>
  );
}
