import { useEffect, useRef, useState } from 'react';
import { Building2, ChevronDown, LogOut, Settings, UserCog } from 'lucide-react';
import { useAuthSession } from '../../hooks/useAuthSession';
import type { AppRouteId } from '../../types';

interface UserProfileMenuProps {
  onNavigate: (pageId: AppRouteId, options?: { replace?: boolean }) => void;
}

const DEFAULT_AVATAR_PATH = '/src/assets/images/avatar_ops_director_1797122464050.jpg';

export function UserProfileMenu({ onNavigate }: UserProfileMenuProps) {
  const {
    user,
    profile,
    activeOrganization,
    activeRole,
    memberships,
    switchOrganization,
    signOut,
  } = useAuthSession();
  const [open, setOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImageError(false);
  }, [profile?.avatar_url]);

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

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Operator';
  const email = profile?.email || user?.email || '';
  const avatarSrc = profile?.avatar_url || DEFAULT_AVATAR_PATH;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex h-10 items-center gap-2.5 rounded-lg border border-slate-800 bg-[#0D1424] px-2.5 text-left transition-colors hover:border-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 whitespace-nowrap shrink-0"
      >
        {imageError ? (
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-600/20 font-mono text-xs font-semibold text-blue-300">
            {initials}
          </span>
        ) : (
          <img
            src={avatarSrc}
            alt={displayName}
            referrerPolicy="no-referrer"
            onError={() => setImageError(true)}
            className="h-6 w-6 rounded-md object-cover"
          />
        )}
        <span className="hidden max-w-[140px] truncate text-xs font-medium text-slate-200 md:inline">
          {displayName}
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-slate-800 bg-[#0D1424] p-2 shadow-2xl"
        >
          <div className="border-b border-slate-800/80 px-3 py-2.5">
            <p className="truncate text-sm font-semibold text-slate-100">{displayName}</p>
            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">{email}</p>
            {activeOrganization && (
              <p className="mt-1.5 text-xs text-slate-300 truncate">
                {activeOrganization.name} ·{' '}
                <span className="font-mono text-blue-400">{activeRole ?? 'Member'}</span>
              </p>
            )}
          </div>

          {memberships.length > 1 && (
            <div className="mt-2 border-b border-slate-800/80 pb-2 px-1">
              <p className="px-2 py-1 text-[11px] font-medium text-slate-500">
                Switch Organization
              </p>
              {memberships.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    switchOrganization(m.organization_id);
                    setOpen(false);
                  }}
                  className={
                    m.organization_id === activeOrganization?.id
                      ? 'flex w-full items-center justify-between rounded-lg bg-blue-600/15 px-2.5 py-1.5 text-xs font-medium text-blue-300'
                      : 'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800/60'
                  }
                >
                  <span className="truncate">{m.organizations?.name ?? m.organization_id}</span>
                  <span className="font-mono text-[11px] text-slate-400">{m.role}</span>
                </button>
              ))}
            </div>
          )}

          <div className="mt-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNavigate('settings-profile');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800/60"
            >
              <UserCog className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>Profile Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNavigate('settings-organization');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800/60"
            >
              <Building2 className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>Organization Settings</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNavigate('settings');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800/60"
            >
              <Settings className="h-4 w-4 text-slate-400" aria-hidden="true" />
              <span>System Settings</span>
            </button>
          </div>

          <div className="mt-1.5 border-t border-slate-800/80 pt-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void signOut().then(() => onNavigate('login', { replace: true }));
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/10"
            >
              <LogOut className="h-4 w-4 text-rose-400" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
