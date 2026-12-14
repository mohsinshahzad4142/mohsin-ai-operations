import type { OrganizationRole } from './auth';

export type ActivityRange = '7d' | '14d' | '30d';

export interface DashboardKpiMetrics {
  totalOrders: number;
  pendingOrders: number;
  processedOrders: number;
  totalCustomers: number;
  totalProducts: number;
  lowStockProducts: number;
  aiAutomationRatePercent: number | null;
  hasHistoricalComparison: boolean;
  totalOrdersDeltaPercent: number | null;
  pendingOrdersDeltaPercent: number | null;
  processedOrdersDeltaPercent: number | null;
  aiRateDeltaPercent: number | null;
}

export interface DailyOrderActivityPoint {
  date: string;
  label: string;
  totalOrders: number;
  processedOrders: number;
}

export interface DashboardOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  date: string;
  amountCents: number;
  currency: string;
  status:
    | 'Draft'
    | 'Pending'
    | 'Confirmed'
    | 'Processing'
    | 'Shipped'
    | 'Delivered'
    | 'Cancelled'
    | 'Awaiting Approval'
    | 'Processed';
  source: 'Email' | 'PDF' | 'PDF Upload' | 'Portal' | 'Manual' | 'AI Agent' | 'API';
}

export interface AiOperationsSummary {
  awaitingProcessing: number;
  processedDocuments: number;
  itemsRequiringReview: number;
  recentAutomationEvents: Array<{
    id: string;
    label: string;
    timestamp: string;
  }>;
}

export type DashboardActivityEventType =
  | 'Order created'
  | 'Order updated'
  | 'Customer added'
  | 'Inventory adjusted'
  | 'Document processed'
  | 'Approval completed'
  | 'Workflow executed';

export interface DashboardActivityEvent {
  id: string;
  eventType: DashboardActivityEventType;
  timestamp: string;
  description: string;
  actor?: string;
}

export interface DashboardPermissions {
  role: OrganizationRole;
  canViewRevenueAmounts: boolean;
  canViewAiOperations: boolean;
  canApproveOrders: boolean;
  canManageOrganization: boolean;
}

export interface OrganizationDashboardPayload {
  organizationId: string;
  range: ActivityRange;
  dataAvailable: boolean;
  pendingModulesNote: string;
  permissions: DashboardPermissions;
  kpis: DashboardKpiMetrics;
  dailyActivity: DailyOrderActivityPoint[];
  recentOrders: DashboardOrderRow[];
  aiOperations: AiOperationsSummary;
  recentActivity: DashboardActivityEvent[];
}
