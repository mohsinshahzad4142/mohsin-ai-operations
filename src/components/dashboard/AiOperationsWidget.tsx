import { Cpu, Lock } from 'lucide-react';
import type { AiOperationsSummary } from '../../types';
import { formatDateTime, formatNumber } from '../../utilities/formatters';
import { CardSkeleton } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';

interface AiOperationsWidgetProps {
  summary: AiOperationsSummary;
  canViewAiOperations: boolean;
  isLoading?: boolean;
  onOpenAiProcessing?: () => void;
}

export function AiOperationsWidget({
  summary,
  canViewAiOperations,
  isLoading = false,
  onOpenAiProcessing,
}: AiOperationsWidgetProps) {
  return (
    <SurfaceCard
      title="AI Operations"
      subtitle="Document parsing and automation queue readiness"
      headerAction={
        canViewAiOperations &&
        onOpenAiProcessing && (
          <button
            type="button"
            onClick={onOpenAiProcessing}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
          >
            Inspect Queue
          </button>
        )
      }
    >
      {isLoading ? (
        <CardSkeleton lines={4} />
      ) : !canViewAiOperations ? (
        <div className="flex items-start gap-3 rounded-lg border border-slate-800 bg-[#070B14] p-4 text-xs text-slate-400">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
          <p className="leading-relaxed">
            AI processing pipeline details require Manager, Admin, or Owner permissions.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="divide-y divide-slate-800/80 text-xs">
            <div className="flex items-center justify-between py-2.5 first:pt-0">
              <dt className="text-slate-400">Documents awaiting processing</dt>
              <dd className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                {formatNumber(summary.awaitingProcessing)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-slate-400">AI processed documents</dt>
              <dd className="font-mono text-sm font-semibold text-blue-400 tabular-nums">
                {formatNumber(summary.processedDocuments)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 last:pb-0">
              <dt className="text-slate-400">Items requiring review</dt>
              <dd className="font-mono text-sm font-semibold text-violet-400 tabular-nums">
                {formatNumber(summary.itemsRequiringReview)}
              </dd>
            </div>
          </dl>

          <div className="border-t border-slate-800/80 pt-3.5">
            <p className="text-xs font-medium text-slate-300">Recent Automation Activity</p>
            {summary.recentAutomationEvents.length === 0 ? (
              <div className="mt-2.5 flex items-start gap-2.5 rounded-lg border border-slate-800/80 bg-[#070B14] p-3 text-xs text-slate-400">
                <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                <p className="leading-relaxed">
                  No automated document runs yet. Upload a PDF or submit an email in AI Processing to start extraction.
                </p>
              </div>
            ) : (
              <ul className="mt-2 space-y-2 text-xs">
                {summary.recentAutomationEvents.map((evt) => (
                  <li key={evt.id} className="flex items-center justify-between gap-2">
                    <span className="truncate text-slate-300">{evt.label}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {formatDateTime(evt.timestamp)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
