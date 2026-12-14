export type NavPageId =
  | 'overview'
  | 'orders'
  | 'order-new'
  | 'order-detail'
  | 'customers'
  | 'customer-detail'
  | 'products'
  | 'product-detail'
  | 'inventory'
  | 'ai-processing'
  | 'workflows'
  | 'approvals'
  | 'analytics'
  | 'activity-logs'
  | 'settings'
  | 'settings-profile'
  | 'settings-organization';

export type PublicAuthRouteId =
  | 'login'
  | 'register'
  | 'forgot-password'
  | 'reset-password';

export type AppRouteId = NavPageId | PublicAuthRouteId | 'onboarding';

export interface RouteParams {
  customerId?: string;
  productId?: string;
  orderId?: string;
}

export type NavSection = 'Core Operations' | 'Intelligence & Automation' | 'Governance & System';

export interface NavDestination {
  id: NavPageId;
  path: string;
  label: string;
  shortDescription: string;
  section: NavSection;
  badgeCountKey?: 'pendingApprovals' | 'reviewQueue';
  hiddenFromSidebar?: boolean;
}

