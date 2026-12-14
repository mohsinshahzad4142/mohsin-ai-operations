import { Activity } from 'lucide-react';
import type { DashboardActivityEvent } from '../../types';
import { formatDateTime } from '../../utilities/formatters';
import { CardSkeleton, EmptyState } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';

interface RecentActivityFeedProps {
  events: DashboardActivityEvent[];
  isLoading?: boolean;
  onOpenActivityLogs?: () => void;
}

export function RecentActivityFeed({
  events,
  isLoading = false,
  onOpenActivityLogs,
}: RecentActivityFeedProps) {
  return (
    <SurfaceCard
      title="Recent Activity"
      subtitle="Chronological log of order, customer, document, approval, and workflow events"
      headerAction={
        onOpenActivityLogs && (
          <button
            type="button"
            onClick={onOpenActivityLogs}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap"
          >
            View Logs
          </button>
        )
      }
    >
      {isLoading ? (
        <CardSkeleton lines={5} />
      ) : events.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No operational events recorded yet"
          description="Events such as orders created, customers added, documents processed, and approvals completed will stream here."
        />
      ) : (
        <ul className="divide-y divide-slate-800/80">
          {events.map((event) => (
            <li key={event.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-blue-300">{event.eventType}</span>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                  {formatDateTime(event.timestamp)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">{event.description}</p>
              {event.actor && (
                <p className="mt-0.5 text-[11px] text-slate-500">{event.actor}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </SurfaceCard>
  );
}
