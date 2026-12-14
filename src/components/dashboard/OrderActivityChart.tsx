import { useState } from 'react';
import { BarChart3 } from 'lucide-react';
import type { ActivityRange, DailyOrderActivityPoint } from '../../types';
import { cn, formatNumber } from '../../utilities/formatters';
import { CardSkeleton, EmptyState } from '../ui/StateViews';
import { SurfaceCard } from '../ui/SurfaceCard';

interface OrderActivityChartProps {
  points: DailyOrderActivityPoint[];
  range: ActivityRange;
  onRangeChange: (nextRange: ActivityRange) => void;
  isLoading?: boolean;
  isSamplePreview?: boolean;
}

const RANGES: Array<{ id: ActivityRange; label: string }> = [
  { id: '7d', label: '7D' },
  { id: '14d', label: '14D' },
  { id: '30d', label: '30D' },
];

export function OrderActivityChart({
  points,
  range,
  onRangeChange,
  isLoading = false,
  isSamplePreview = false,
}: OrderActivityChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const maxOrders = Math.max(4, ...points.map((p) => p.totalOrders));
  const yTicks = [maxOrders, Math.round(maxOrders / 2), 0];

  return (
    <SurfaceCard
      title="Daily Order Activity"
      subtitle={
        isSamplePreview
          ? 'Sample preview · Illustrative daily intake series'
          : 'Daily order intake and completion volume for the active organization'
      }
      headerAction={
        <div
          className="inline-flex items-center rounded-lg border border-slate-800 bg-[#070B14] p-1"
          role="group"
          aria-label="Order activity date range"
        >
          {RANGES.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onRangeChange(item.id)}
              className={cn(
                'rounded-md px-2.5 py-1 font-mono text-[11px] font-medium transition-colors whitespace-nowrap',
                range === item.id
                  ? 'bg-[#17233B] text-blue-300'
                  : 'text-slate-400 hover:text-slate-200'
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    >
      {isLoading ? (
        <CardSkeleton lines={6} />
      ) : points.length === 0 ? (
        <EmptyState
          icon={BarChart3}
          title="No daily order activity recorded yet"
          description="Daily order counts and automated processing trends will appear here once purchase orders are recorded in Part 4."
        />
      ) : (
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <div className="flex items-center gap-5">
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" aria-hidden="true" />
                <span>Total Orders</span>
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-xs bg-violet-500" aria-hidden="true" />
                <span>Processed</span>
              </span>
            </div>
            {hoveredIndex !== null && points[hoveredIndex] && (
              <span className="font-mono text-xs text-slate-200 tabular-nums">
                {points[hoveredIndex].label}: {formatNumber(points[hoveredIndex].totalOrders)} total ·{' '}
                {formatNumber(points[hoveredIndex].processedOrders)} processed
              </span>
            )}
          </div>

          <div className="relative flex gap-3">
            <div className="flex h-52 flex-col justify-between pb-6 text-right font-mono text-[11px] text-slate-500 tabular-nums">
              {yTicks.map((tick, idx) => (
                <span key={idx}>{tick}</span>
              ))}
            </div>

            <div className="relative flex-1">
              <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
                {yTicks.map((_, idx) => (
                  <div key={idx} className="w-full border-t border-slate-800/70" />
                ))}
              </div>

              <div
                className="relative grid h-52 items-end gap-2 pb-6"
                style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
              >
                {points.map((point, index) => {
                  const totalHeightPct = Math.max(4, Math.round((point.totalOrders / maxOrders) * 100));
                  const processedHeightPct = Math.max(
                    2,
                    Math.round((point.processedOrders / maxOrders) * 100)
                  );
                  return (
                    <div
                      key={point.date}
                      onMouseEnter={() => setHoveredIndex(index)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      className="group relative flex h-full flex-col justify-end"
                    >
                      <div className="flex h-full items-end justify-center gap-1">
                        <div
                          className="w-full max-w-[14px] rounded-t-sm bg-blue-500/85 transition-opacity group-hover:bg-blue-400"
                          style={{ height: `${totalHeightPct}%` }}
                          title={`${point.label}: ${point.totalOrders} total orders`}
                        />
                        <div
                          className="w-full max-w-[14px] rounded-t-sm bg-violet-500/85 transition-opacity group-hover:bg-violet-400"
                          style={{ height: `${processedHeightPct}%` }}
                          title={`${point.label}: ${point.processedOrders} processed`}
                        />
                      </div>
                      <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 font-mono text-[10px] text-slate-400 whitespace-nowrap">
                        {point.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </SurfaceCard>
  );
}
