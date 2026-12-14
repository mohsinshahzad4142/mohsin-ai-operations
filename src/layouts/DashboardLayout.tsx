import { useEffect, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BarChart3,
  Boxes,
  CheckSquare,
  ChevronRight,
  Cpu,
  LayoutDashboard,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingCart,
  Users,
  Workflow,
  X,
} from 'lucide-react';
import { useAuthSession } from '../hooks/useAuthSession';
import type { NavigateOptions } from '../hooks/useNavigation';
import type {
  AppRouteId,
  NavDestination,
  NavPageId,
  NavSection,
  OperationalNotification,
} from '../types';
import { cn } from '../utilities/formatters';
import { NAV_DESTINATIONS } from '../utilities/navigationConfig';
import { NotificationMenu } from '../components/navigation/NotificationMenu';
import { OrganizationSwitcher } from '../components/navigation/OrganizationSwitcher';
import { UserProfileMenu } from '../components/navigation/UserProfileMenu';

interface DashboardLayoutProps {
  activePage: NavPageId;
  activeDestination: NavDestination;
  onNavigate: (pageId: AppRouteId, options?: NavigateOptions) => void;
  notifications: OperationalNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  pendingApprovalsCount: number;
  reviewQueueCount: number;
  children: ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = 'mohsin_ai_sidebar_collapsed';

const PAGE_ICONS: Record<NavPageId, LucideIcon> = {
  overview: LayoutDashboard,
  orders: ShoppingCart,
  'order-new': ShoppingCart,
  'order-detail': ShoppingCart,
  customers: Users,
  'customer-detail': Users,
  products: Package,
  'product-detail': Package,
  inventory: Boxes,
  'ai-processing': Cpu,
  workflows: Workflow,
  approvals: CheckSquare,
  analytics: BarChart3,
  'activity-logs': Activity,
  settings: Settings,
  'settings-profile': Settings,
  'settings-organization': Settings,
};

const SECTIONS: NavSection[] = [
  'Core Operations',
  'Intelligence & Automation',
  'Governance & System',
];

export function DashboardLayout({
  activePage,
  activeDestination,
  onNavigate,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  pendingApprovalsCount,
  reviewQueueCount,
  children,
}: DashboardLayoutProps) {
  const { activeOrganization, activeRole } = useAuthSession();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
  });

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileMenuOpen]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      }
      return next;
    });
  };

  const handleSelectPage = (pageId: NavPageId) => {
    onNavigate(pageId);
    setMobileMenuOpen(false);
  };

  const sidebarHighlightId: NavPageId =
    activePage === 'settings-profile' || activePage === 'settings-organization'
      ? 'settings'
      : activePage === 'customer-detail'
        ? 'customers'
        : activePage === 'product-detail'
          ? 'products'
          : activePage === 'order-new' || activePage === 'order-detail'
            ? 'orders'
            : activePage;

  const parentSectionRoute: { id: NavPageId; label: string } | null =
    activePage === 'settings-profile' || activePage === 'settings-organization'
      ? { id: 'settings', label: 'Settings' }
      : activePage === 'customer-detail'
        ? { id: 'customers', label: 'Customers' }
        : activePage === 'product-detail'
          ? { id: 'products', label: 'Products' }
          : activePage === 'order-new' || activePage === 'order-detail'
            ? { id: 'orders', label: 'Orders' }
            : null;

  const renderNavItems = (isCollapsedRail: boolean) => (
    <nav
      aria-label="Primary workspace navigation"
      className="flex-1 space-y-5 px-3 py-5 overflow-y-auto"
    >
      {SECTIONS.map((section) => {
        const items = NAV_DESTINATIONS.filter(
          (dest) => dest.section === section && !dest.hiddenFromSidebar
        );
        return (
          <div key={section}>
            {!isCollapsedRail && (
              <p className="px-3 text-[11px] font-medium tracking-wide text-slate-500">
                {section}
              </p>
            )}
            <ul className={cn('space-y-1', !isCollapsedRail && 'mt-2')}>
              {items.map((item) => {
                const Icon = PAGE_ICONS[item.id];
                const isActive = sidebarHighlightId === item.id;
                const count =
                  item.badgeCountKey === 'pendingApprovals'
                    ? pendingApprovalsCount
                    : item.badgeCountKey === 'reviewQueue'
                      ? reviewQueueCount
                      : 0;

                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectPage(item.id)}
                      title={isCollapsedRail ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex w-full items-center rounded-lg py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500',
                        isCollapsedRail ? 'justify-center px-2' : 'justify-between gap-2 px-3',
                        isActive
                          ? 'bg-gradient-to-r from-blue-600/20 to-violet-600/10 text-slate-50 ring-1 ring-inset ring-blue-500/30'
                          : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-100'
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isActive ? 'text-blue-400' : 'text-slate-500'
                          )}
                          aria-hidden="true"
                        />
                        {!isCollapsedRail && (
                          <span className="truncate whitespace-nowrap">{item.label}</span>
                        )}
                      </span>
                      {!isCollapsedRail && count > 0 && (
                        <span
                          className={cn(
                            'font-mono text-[11px] tabular-nums shrink-0',
                            isActive ? 'text-blue-300' : 'text-slate-400'
                          )}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={cn(
          'hidden lg:flex lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-800/90 lg:bg-[#0A101D] sticky top-0 h-screen transition-[width] duration-150',
          collapsed ? 'lg:w-[76px]' : 'lg:w-[264px]'
        )}
      >
        <div
          className={cn(
            'flex h-16 items-center border-b border-slate-800/90 shrink-0',
            collapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'
          )}
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-sm shrink-0">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <path d="M4 17V7l8 5 8-5v10" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M12 12v8" strokeLinecap="round" />
              </svg>
            </div>
            {!collapsed && (
              <span className="font-display text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap truncate">
                Mohsin AI Ops
              </span>
            )}
          </div>

          {!collapsed && (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/70 hover:text-slate-100 shrink-0"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {renderNavItems(collapsed)}

        <div className="border-t border-slate-800/90 px-3 py-3 text-xs text-slate-400 shrink-0">
          {collapsed ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="px-2">
              <p className="truncate font-medium text-slate-200">
                {activeOrganization?.name ?? 'Workspace'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {activeRole ? `Role: ${activeRole}` : 'Multi-tenant session'} ·{' '}
                {activeOrganization?.business_type ?? 'B2B'}
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-slate-800 bg-[#0A101D] h-full">
            <div className="flex h-16 items-center justify-between border-b border-slate-800 px-5 shrink-0">
              <span className="font-display text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
                Mohsin AI Operations
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {renderNavItems(false)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-800/90 bg-[#070B14]/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0D1424] text-slate-300 hover:text-slate-100 lg:hidden shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs sm:text-sm">
              <button
                type="button"
                onClick={() => onNavigate('overview')}
                className="hidden text-slate-400 hover:text-slate-200 sm:inline whitespace-nowrap truncate max-w-[160px]"
              >
                {activeOrganization?.name ?? 'Workspace'}
              </button>
              <ChevronRight className="hidden h-3.5 w-3.5 text-slate-600 sm:inline shrink-0" aria-hidden="true" />
              {parentSectionRoute && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate(parentSectionRoute.id)}
                    className="hidden text-slate-400 hover:text-slate-200 md:inline whitespace-nowrap"
                  >
                    {parentSectionRoute.label}
                  </button>
                  <ChevronRight className="hidden h-3.5 w-3.5 text-slate-600 md:inline shrink-0" aria-hidden="true" />
                </>
              )}
              <span className="truncate font-medium text-slate-100 whitespace-nowrap">
                {activeDestination.label}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:block">
              <OrganizationSwitcher onNavigate={onNavigate} />
            </div>
            <NotificationMenu
              notifications={notifications}
              onMarkRead={onMarkNotificationRead}
              onMarkAllRead={onMarkAllNotificationsRead}
              onNavigate={(pageId) => onNavigate(pageId)}
            />
            <UserProfileMenu onNavigate={onNavigate} />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
