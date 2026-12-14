import type { AppRouteId, NavDestination, RouteParams } from '../types';

export const NAV_DESTINATIONS: NavDestination[] = [
  {
    id: 'overview',
    path: '/overview',
    label: 'Overview',
    shortDescription: 'Operational command center and workspace health across all pipelines.',
    section: 'Core Operations',
  },
  {
    id: 'orders',
    path: '/orders',
    label: 'Orders',
    shortDescription: 'Create, validate, and track B2B purchase orders from draft through delivery.',
    section: 'Core Operations',
  },
  {
    id: 'order-new',
    path: '/orders/new',
    label: 'Create Order',
    shortDescription: 'Build a multi-line customer purchase order with automated pricing and totals.',
    section: 'Core Operations',
    hiddenFromSidebar: true,
  },
  {
    id: 'order-detail',
    path: '/orders',
    label: 'Order Details',
    shortDescription: 'Inspect line items, stock reservations, and order lifecycle transitions.',
    section: 'Core Operations',
    hiddenFromSidebar: true,
  },
  {
    id: 'customers',
    path: '/customers',
    label: 'Customers',
    shortDescription: 'Manage wholesale buyer profiles, addresses, tax IDs, and order histories.',
    section: 'Core Operations',
  },
  {
    id: 'customer-detail',
    path: '/customers',
    label: 'Customer Details',
    shortDescription: 'Customer profile, spending metrics, and linked order history.',
    section: 'Core Operations',
    hiddenFromSidebar: true,
  },
  {
    id: 'products',
    path: '/products',
    label: 'Products',
    shortDescription: 'Manage SKUs, pricing tiers, categories, and reorder thresholds.',
    section: 'Core Operations',
  },
  {
    id: 'product-detail',
    path: '/products',
    label: 'Product Details',
    shortDescription: 'SKU pricing, reserved units, and product stock movement ledger.',
    section: 'Core Operations',
    hiddenFromSidebar: true,
  },
  {
    id: 'inventory',
    path: '/inventory',
    label: 'Inventory',
    shortDescription: 'Monitor available stock, low-stock alerts, stock-in receipts, and adjustments.',
    section: 'Core Operations',
  },
  {
    id: 'ai-processing',
    path: '/ai-processing',
    label: 'AI Processing',
    shortDescription: 'Document parsing queue and structured order extraction confidence.',
    section: 'Intelligence & Automation',
    badgeCountKey: 'reviewQueue',
  },
  {
    id: 'workflows',
    path: '/workflows',
    label: 'Automation Workflows',
    shortDescription: 'Rule-based routing, validation checks, and escalation policies.',
    section: 'Intelligence & Automation',
  },
  {
    id: 'approvals',
    path: '/approvals',
    label: 'Approvals',
    shortDescription: 'Human-in-the-loop review queue for exceptions and high-value orders.',
    section: 'Governance & System',
    badgeCountKey: 'pendingApprovals',
  },
  {
    id: 'analytics',
    path: '/analytics',
    label: 'Analytics',
    shortDescription: 'Throughput trends, channel distribution, and extraction accuracy.',
    section: 'Governance & System',
  },
  {
    id: 'activity-logs',
    path: '/activity-logs',
    label: 'Activity Logs',
    shortDescription: 'Auditable operational trail across orders, inventory, and approvals.',
    section: 'Governance & System',
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'Settings',
    shortDescription: 'Workspace configuration, profile, organization, and integration readiness.',
    section: 'Governance & System',
  },
  {
    id: 'settings-profile',
    path: '/settings/profile',
    label: 'Profile Settings',
    shortDescription: 'Manage your personal profile, avatar, and active organization role.',
    section: 'Governance & System',
    hiddenFromSidebar: true,
  },
  {
    id: 'settings-organization',
    path: '/settings/organization',
    label: 'Organization Settings',
    shortDescription: 'Manage organization details, member roles, and team invitation foundation.',
    section: 'Governance & System',
    hiddenFromSidebar: true,
  },
];

export const ROUTE_PATH_MAP: Record<AppRouteId, string> = {
  overview: '/overview',
  orders: '/orders',
  'order-new': '/orders/new',
  'order-detail': '/orders',
  customers: '/customers',
  'customer-detail': '/customers',
  products: '/products',
  'product-detail': '/products',
  inventory: '/inventory',
  'ai-processing': '/ai-processing',
  workflows: '/workflows',
  approvals: '/approvals',
  analytics: '/analytics',
  'activity-logs': '/activity-logs',
  settings: '/settings',
  'settings-profile': '/settings/profile',
  'settings-organization': '/settings/organization',
  login: '/login',
  register: '/register',
  'forgot-password': '/forgot-password',
  'reset-password': '/reset-password',
  onboarding: '/onboarding',
};

const PATH_TO_ROUTE_MAP = new Map<string, AppRouteId>([
  ['/overview', 'overview'],
  ['/orders', 'orders'],
  ['/orders/new', 'order-new'],
  ['/customers', 'customers'],
  ['/products', 'products'],
  ['/inventory', 'inventory'],
  ['/ai-processing', 'ai-processing'],
  ['/workflows', 'workflows'],
  ['/approvals', 'approvals'],
  ['/analytics', 'analytics'],
  ['/activity-logs', 'activity-logs'],
  ['/settings', 'settings'],
  ['/settings/profile', 'settings-profile'],
  ['/settings/organization', 'settings-organization'],
  ['/login', 'login'],
  ['/register', 'register'],
  ['/forgot-password', 'forgot-password'],
  ['/reset-password', 'reset-password'],
  ['/onboarding', 'onboarding'],
]);

export interface ResolvedLocation {
  routeId: AppRouteId;
  params: RouteParams;
}

export function buildPathForRoute(routeId: AppRouteId, params?: RouteParams): string {
  if (routeId === 'customer-detail' && params?.customerId) {
    return `/customers/${encodeURIComponent(params.customerId)}`;
  }
  if (routeId === 'product-detail' && params?.productId) {
    return `/products/${encodeURIComponent(params.productId)}`;
  }
  if (routeId === 'order-detail' && params?.orderId) {
    return `/orders/${encodeURIComponent(params.orderId)}`;
  }
  return ROUTE_PATH_MAP[routeId] ?? '/overview';
}

export function resolveRouteFromLocation(pathname: string, hash: string): ResolvedLocation {
  const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  if (normalizedPath === '/') {
    const hashId = hash.replace(/^#/, '') as AppRouteId;
    if (hashId && hashId in ROUTE_PATH_MAP) {
      return { routeId: hashId, params: {} };
    }
    return { routeId: 'overview', params: {} };
  }

  const exact = PATH_TO_ROUTE_MAP.get(normalizedPath);
  if (exact) {
    return { routeId: exact, params: {} };
  }

  const customerMatch = /^\/customers\/([^/]+)$/.exec(normalizedPath);
  if (customerMatch) {
    return {
      routeId: 'customer-detail',
      params: { customerId: decodeURIComponent(customerMatch[1]) },
    };
  }

  const productMatch = /^\/products\/([^/]+)$/.exec(normalizedPath);
  if (productMatch) {
    return {
      routeId: 'product-detail',
      params: { productId: decodeURIComponent(productMatch[1]) },
    };
  }

  const orderMatch = /^\/orders\/([^/]+)$/.exec(normalizedPath);
  if (orderMatch) {
    const segment = decodeURIComponent(orderMatch[1]);
    if (segment === 'new') {
      return { routeId: 'order-new', params: {} };
    }
    return {
      routeId: 'order-detail',
      params: { orderId: segment },
    };
  }

  return { routeId: 'overview', params: {} };
}
