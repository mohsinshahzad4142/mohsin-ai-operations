import { useEffect, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, Plus, Settings2 } from 'lucide-react';
import { useAuthSession } from '../../hooks/useAuthSession';
import { useToast } from '../ui/ToastProvider';
import type { AppRouteId } from '../../types';
import { cn } from '../../utilities/formatters';

interface OrganizationSwitcherProps {
  onNavigate: (routeId: AppRouteId) => void;
}

export function OrganizationSwitcher({ onNavigate }: OrganizationSwitcherProps) {
  const { activeOrganization, activeRole, memberships, switchOrganization } = useAuthSession();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  if (!activeOrganization) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Switch organization"
        className="inline-flex h-10 max-w-[220px] items-center gap-2 rounded-lg border border-slate-800 bg-[#0D1424] px-3 text-left text-xs transition-colors hover:border-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 shrink-0"
      >
        <Building2 className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
        <span className="truncate font-medium text-slate-200">{activeOrganization.name}</span>
        <span className="hidden font-mono text-[11px] text-slate-400 sm:inline">
          · {activeRole ?? 'Member'}
        </span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-72 rounded-xl border border-slate-800 bg-[#0D1424] p-2 shadow-2xl"
        >
          <div className="px-2.5 py-2 border-b border-slate-800/80">
            <p className="text-[11px] font-medium text-slate-400">Organizations ({memberships.length})</p>
          </div>

          <div className="mt-1.5 max-h-56 space-y-0.5 overflow-y-auto">
            {memberships.map((membership) => {
              const org = membership.organizations;
              const orgName = org?.name ?? membership.organization_id;
              const isCurrent = membership.organization_id === activeOrganization.id;
              return (
                <button
                  key={membership.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (!isCurrent) {
                      switchOrganization(membership.organization_id);
                      showToast({
                        title: `Switched to ${orgName}`,
                        description: `Active role: ${membership.role}`,
                        tone: 'info',
                      });
                    }
                    setOpen(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors',
                    isCurrent
                      ? 'bg-blue-600/15 text-blue-200'
                      : 'text-slate-300 hover:bg-slate-800/60'
                  )}
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{orgName}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {membership.role} · {org?.business_type ?? 'B2B'}
                    </p>
                  </div>
                  {isCurrent && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-1.5 border-t border-slate-800/80 pt-1.5 space-y-0.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNavigate('settings-organization');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800/60 hover:text-slate-100"
            >
              <Settings2 className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Organization settings</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onNavigate('onboarding');
                setOpen(false);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-blue-300 hover:bg-slate-800/60"
            >
              <Plus className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              <span>Create new organization</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
