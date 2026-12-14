import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, ArrowRight } from 'lucide-react';
import type { NavPageId, OperationalNotification } from '../../types';
import { cn, formatDateTime } from '../../utilities/formatters';

interface NotificationMenuProps {
  notifications: OperationalNotification[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (pageId: NavPageId) => void;
}

export function NotificationMenu({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: NotificationMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((item) => !item.read).length;

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Notifications (${unreadCount} unread)`}
        className="relative inline-flex h-10 items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 whitespace-nowrap shrink-0"
      >
        <Bell className="h-4 w-4 text-slate-400" aria-hidden="true" />
        <span className="hidden sm:inline">Alerts</span>
        {unreadCount > 0 && (
          <span className="font-mono text-[11px] font-semibold text-blue-400 tabular-nums">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Operational notifications"
          className="absolute right-0 z-50 mt-2 w-80 sm:w-96 rounded-xl border border-slate-800 bg-[#0D1424] shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-800/80 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-slate-100">Notifications</p>
              <p className="text-[11px] text-slate-400">Organization operational alerts</p>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark all read</span>
              </button>
            )}
          </div>

          <div className="max-h-80 divide-y divide-slate-800/70 overflow-y-auto">
            {notifications.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-slate-400">
                No operational notifications yet. Alerts will appear here as order and AI workflows run.
              </p>
            ) : (
              notifications.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onMarkRead(item.id);
                    onNavigate(item.targetPage);
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-800/40',
                    !item.read && 'bg-blue-500/[0.04]'
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={cn(
                          'font-medium',
                          item.read ? 'text-slate-300' : 'text-slate-100'
                        )}
                      >
                        {item.title}
                      </span>
                      {!item.read && (
                        <span className="text-[11px] font-medium text-blue-400">Unread</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{item.detail}</p>
                    <p className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatDateTime(item.timestamp)}
                    </p>
                  </div>
                  <ArrowRight className="mt-1 h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
