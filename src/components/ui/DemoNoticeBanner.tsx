import { Info } from 'lucide-react';

interface DemoNoticeBannerProps {
  title?: string;
  message: string;
}

export function DemoNoticeBanner({
  title = 'Part 1 Foundation · Demo Environment',
  message,
}: DemoNoticeBannerProps) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-blue-500/25 bg-blue-500/[0.06] px-4 py-3 text-xs text-slate-300">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-400" aria-hidden="true" />
      <div className="min-w-0 leading-relaxed">
        <span className="font-semibold text-blue-200">{title}</span>
        <span className="mx-2 text-slate-500" aria-hidden="true">
          ·
        </span>
        <span className="text-slate-300">{message}</span>
      </div>
    </div>
  );
}
