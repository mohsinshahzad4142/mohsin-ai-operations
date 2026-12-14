import type { OrganizationRole } from './auth';

export type AnalyticsGranularity = 'day' | 'week' | 'month';

export interface AnalyticsQueryParams {
  dateFrom: string;
  dateTo: string;
  granularity: AnalyticsGranularity;
  status: string;
  customerId: string;
}

export interface AiUsageQueryParams {
  dateFrom: string;
  dateTo: string;
  requestType: string;
  requestStatus: string;
  modelName: string;
  page: number;
  pageSize: number;
}

export interface AiUsageLogRecord {
  id: string;
  organizationId: string;
  userId: string;
  provider: string;
  modelName: string;
  requestType: string;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  tokenCountSource: 'provider_reported' | 'unavailable';
  requestStatus: 'success' | 'error';
  errorCode: string | null;
  durationMs: number | null;
  correlationId: string | null;
  createdAt: string;
}

export interface AiUsageSummary {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  rateLimitedRequests: number;
  providerReportedCount: number;
  unavailableTokenCount: number;
  totalInputTokens: number | null;
  totalOutputTokens: number | null;
  totalTokens: number | null;
  avgDurationMs: number | null;
  p95DurationMs: number | null;
  durationSampleCount: number;
  featureBreakdown: Array<{
    requestType: string;
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    inputTokens: number | null;
    outputTokens: number | null;
    totalTokens: number | null;
    unavailableTokenCount: number;
    avgDurationMs: number | null;
  }>;
  modelBreakdown: Array<{
    modelName: string;
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    totalTokens: number | null;
    unavailableTokenCount: number;
  }>;
  errorBreakdown: Array<{
    errorCode: string;
    count: number;
  }>;
  pricingNote: string;
}

export interface AiUsageResponse {
  organizationId: string;
  missingTable: boolean;
  filters: Omit<AiUsageQueryParams, 'page' | 'pageSize'>;
  summary: AiUsageSummary;
  items: AiUsageLogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface OrganizationAnalyticsResponse {
  organizationId: string;
  organizationName: string;
  generatedAt: string;
  filters: AnalyticsQueryParams;
  permissions: {
    role: OrganizationRole;
    canViewFinancialMetrics: boolean;
    canExportAnalytics: boolean;
    canViewSecurityAuditLogs: boolean;
  };
  orderAnalytics: {
    totalOrders: number;
    pendingOrders: number;
    successfullyProcessedOrders: number;
    cancelledOrders: number;
    approvedProposalsCount: number;
    rejectedProposalsCount: number;
    executedAutomationOrdersCount: number;
    failedOrderProcessingCount: number;
    ordersByStatus: Array<{ status: string; count: number }>;
    ordersBySource: Array<{ source: string; count: number }>;
    volumeTrend: Array<{
      bucket: string;
      label: string;
      totalOrders: number;
      processedOrders: number;
      pendingOrders: number;
      cancelledOrders: number;
    }>;
  };
  orderValueAnalytics: {
    restricted: boolean;
    metricDefinition: string;
    nonCancelledOrderCount: number;
    primaryCurrency: string;
    hasMixedCurrencies: boolean;
    totalOrderValue: number | null;
    averageOrderValue: number | null;
    currencyBreakdown: Array<{
      currency: string;
      orderCount: number;
      totalValue: number;
      averageValue: number;
    }>;
    valueTrend: Array<{
      bucket: string;
      label: string;
      orderCount: number;
      primaryCurrencyValue: number;
      totalsByCurrency: Record<string, number>;
    }>;
    topCustomers: Array<{
      customerId: string;
      companyName: string;
      customerCode: string;
      orderCount: number;
      totalValue: number | null;
      currency: string;
      lastOrderDate: string;
    }>;
  };
  inventoryAnalytics: {
    activeProductsCount: number;
    lowStockProductsCount: number;
    outOfStockProductsCount: number;
    totalOnHandUnits: number;
    totalReservedUnits: number;
    movementSummary: {
      stockInUnits: number;
      stockOutUnits: number;
      netAdjustmentUnits: number;
      reservedUnits: number;
      releasedUnits: number;
      totalTransactions: number;
    };
    movementTrend: Array<{
      bucket: string;
      label: string;
      stockIn: number;
      stockOut: number;
      adjustments: number;
      reservations: number;
    }>;
    lowStockProducts: Array<{
      id: string;
      sku: string;
      name: string;
      availableQuantity: number;
      minimumStockLevel: number;
      unit: string;
    }>;
    topOrderedProducts: Array<{
      productId: string | null;
      sku: string;
      productName: string;
      totalQuantity: number;
      orderCount: number;
      totalValue: number | null;
      currency: string;
    }>;
  };
  aiAutomationAnalytics: {
    modulesAvailable: boolean;
    documentsProcessed: number;
    emailOrdersProcessed: number;
    successfulExtractions: number;
    failedExtractions: number;
    validationOutcomes: {
      total: number;
      passed: number;
      passedWithWarnings: number;
      needsReview: number;
      failed: number;
    };
    proposalsRequiringReview: number;
    approvedProposals: number;
    rejectedProposals: number;
    automationExecutions: {
      total: number;
      succeeded: number;
      failed: number;
      blocked: number;
      successRatePercent: number | null;
    };
    processingTimeStats: {
      workflowAvgDurationMs: number | null;
      workflowSampleCount: number;
      automationAvgDurationMs: number | null;
      automationSampleCount: number;
      aiAvgDurationMs: number | null;
      aiSampleCount: number;
    };
  };
  aiUsageSummary: AiUsageSummary;
}

export type AuditLogCategory =
  | 'auth'
  | 'security'
  | 'organization'
  | 'customer'
  | 'product'
  | 'inventory'
  | 'order'
  | 'document'
  | 'ai'
  | 'workflow'
  | 'approval'
  | 'automation'
  | 'export';

export type AuditLogOutcome = 'success' | 'failure' | 'warning' | 'info';

export interface AuditLogItem {
  id: string;
  organization_id: string | null;
  actor_user_id: string | null;
  actor_role: string | null;
  actor_name: string | null;
  category: AuditLogCategory;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  outcome: AuditLogOutcome;
  summary: string;
  metadata: Record<string, unknown>;
  correlation_id: string | null;
  created_at: string;
}

export interface AuditLogsResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  canViewSecurityEvents: boolean;
  canExport: boolean;
  summary: {
    totalMatching: number;
    failureCount: number;
    warningCount: number;
    securityCount: number | null;
  };
}
