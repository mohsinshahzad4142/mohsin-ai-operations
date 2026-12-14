import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALLOWED_ORDER_STATUSES,
  isMissingRelationError,
} from '../lib/businessValidation.ts';
import type { OrgRole } from '../middleware/authMiddleware.ts';

export type AnalyticsGranularity = 'day' | 'week' | 'month';

export interface AnalyticsQueryFilters {
  dateFrom: string;
  dateTo: string;
  granularity: AnalyticsGranularity;
  status: string;
  customerId: string;
}

export interface AiUsageFilters {
  dateFrom: string;
  dateTo: string;
  requestType: string;
  requestStatus: string;
  modelName: string;
}

export interface AiUsageLogRow {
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

export interface AiUsageSummaryPayload {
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

export interface OrganizationAnalyticsPayload {
  organizationId: string;
  organizationName: string;
  generatedAt: string;
  filters: AnalyticsQueryFilters;
  permissions: {
    role: OrgRole;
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
  aiUsageSummary: AiUsageSummaryPayload;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function defaultDateRange(): { dateFrom: string; dateTo: string } {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  const fromDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29));
  return {
    dateFrom: fromDate.toISOString().slice(0, 10),
    dateTo: to,
  };
}

export function parseAnalyticsFilters(query: Record<string, unknown>): AnalyticsQueryFilters {
  const defaults = defaultDateRange();
  let dateFrom =
    typeof query.dateFrom === 'string' && DATE_PATTERN.test(query.dateFrom.trim())
      ? query.dateFrom.trim()
      : defaults.dateFrom;
  let dateTo =
    typeof query.dateTo === 'string' && DATE_PATTERN.test(query.dateTo.trim())
      ? query.dateTo.trim()
      : defaults.dateTo;

  if (dateFrom > dateTo) {
    const tmp = dateFrom;
    dateFrom = dateTo;
    dateTo = tmp;
  }

  const rawGranularity = query.granularity;
  const granularity: AnalyticsGranularity =
    rawGranularity === 'week' || rawGranularity === 'month' ? rawGranularity : 'day';

  const rawStatus = typeof query.status === 'string' ? query.status.trim() : 'all';
  const status = ALLOWED_ORDER_STATUSES.has(rawStatus) ? rawStatus : 'all';

  const rawCustomerId = typeof query.customerId === 'string' ? query.customerId.trim() : '';
  const customerId = /^[0-9a-f-]{36}$/i.test(rawCustomerId) ? rawCustomerId : '';

  return {
    dateFrom,
    dateTo,
    granularity,
    status,
    customerId,
  };
}

export function parseAiUsageFilters(query: Record<string, unknown>): AiUsageFilters {
  const defaults = defaultDateRange();
  let dateFrom =
    typeof query.dateFrom === 'string' && DATE_PATTERN.test(query.dateFrom.trim())
      ? query.dateFrom.trim()
      : defaults.dateFrom;
  let dateTo =
    typeof query.dateTo === 'string' && DATE_PATTERN.test(query.dateTo.trim())
      ? query.dateTo.trim()
      : defaults.dateTo;

  if (dateFrom > dateTo) {
    const tmp = dateFrom;
    dateFrom = dateTo;
    dateTo = tmp;
  }

  const requestType =
    typeof query.requestType === 'string' && query.requestType.trim()
      ? query.requestType.trim().slice(0, 50)
      : 'all';
  const requestStatus =
    query.requestStatus === 'success' || query.requestStatus === 'error'
      ? query.requestStatus
      : 'all';
  const modelName =
    typeof query.modelName === 'string' && query.modelName.trim()
      ? query.modelName.trim().slice(0, 80)
      : 'all';

  return {
    dateFrom,
    dateTo,
    requestType,
    requestStatus,
    modelName,
  };
}

function toBucketKey(isoTimestampOrDate: string, granularity: AnalyticsGranularity): string {
  const datePart = isoTimestampOrDate.slice(0, 10);
  if (!DATE_PATTERN.test(datePart)) return 'unknown';

  if (granularity === 'month') {
    return datePart.slice(0, 7);
  }

  if (granularity === 'week') {
    const d = new Date(`${datePart}T00:00:00Z`);
    const day = d.getUTCDay(); // 0=Sun..6=Sat
    const diffToMonday = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diffToMonday);
    return d.toISOString().slice(0, 10);
  }

  return datePart;
}

function formatBucketLabel(bucket: string, granularity: AnalyticsGranularity): string {
  if (bucket === 'unknown') return 'Unknown';
  if (granularity === 'month') {
    const d = new Date(`${bucket}-01T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  }
  const d = new Date(`${bucket}T00:00:00Z`);
  const formatted = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
  return granularity === 'week' ? `Wk ${formatted}` : formatted;
}

function generateBucketSequence(
  dateFrom: string,
  dateTo: string,
  granularity: AnalyticsGranularity
): string[] {
  const buckets: string[] = [];
  const seen = new Set<string>();
  const current = new Date(`${dateFrom}T00:00:00Z`);
  const end = new Date(`${dateTo}T00:00:00Z`);

  let safety = 0;
  while (current <= end && safety < 400) {
    safety += 1;
    const key = toBucketKey(current.toISOString().slice(0, 10), granularity);
    if (!seen.has(key)) {
      seen.add(key);
      buckets.push(key);
    }
    if (granularity === 'month') {
      current.setUTCMonth(current.getUTCMonth() + 1, 1);
    } else if (granularity === 'week') {
      current.setUTCDate(current.getUTCDate() + 7);
    } else {
      current.setUTCDate(current.getUTCDate() + 1);
    }
  }
  return buckets;
}

function computeAverage(values: number[]): number | null {
  if (values.length === 0) return null;
  const total = values.reduce((sum, v) => sum + v, 0);
  return Math.round(total / values.length);
}

function computeP95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
  return Math.round(sorted[index]);
}

function computeDurationBetweenIso(startIso: unknown, endIso: unknown): number | null {
  if (typeof startIso !== 'string' || typeof endIso !== 'string') return null;
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null;
  return Math.round(endMs - startMs);
}

function isMissingDurationColumn(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    Boolean(error.message && /duration_ms|correlation_id|column/i.test(error.message))
  );
}

export function aggregateAiUsageSummary(rows: AiUsageLogRow[]): AiUsageSummaryPayload {
  let successfulRequests = 0;
  let failedRequests = 0;
  let rateLimitedRequests = 0;
  let providerReportedCount = 0;
  let unavailableTokenCount = 0;
  let inputTokenSum = 0;
  let outputTokenSum = 0;
  const durations: number[] = [];

  const featureMap = new Map<
    string,
    {
      totalRequests: number;
      successfulRequests: number;
      failedRequests: number;
      providerReportedCount: number;
      unavailableTokenCount: number;
      inputTokens: number;
      outputTokens: number;
      durations: number[];
    }
  >();

  const modelMap = new Map<
    string,
    {
      totalRequests: number;
      successfulRequests: number;
      failedRequests: number;
      providerReportedCount: number;
      unavailableTokenCount: number;
      totalTokens: number;
    }
  >();

  const errorMap = new Map<string, number>();

  for (const row of rows) {
    const isSuccess = row.requestStatus === 'success';
    if (isSuccess) {
      successfulRequests += 1;
    } else {
      failedRequests += 1;
      const errKey = row.errorCode || 'AI_PROCESSING_ERROR';
      errorMap.set(errKey, (errorMap.get(errKey) ?? 0) + 1);
      if (errKey === 'AI_RATE_LIMITED') {
        rateLimitedRequests += 1;
      }
    }

    const hasReportedTokens =
      row.tokenCountSource === 'provider_reported' &&
      (row.inputTokens !== null || row.outputTokens !== null);

    if (hasReportedTokens) {
      providerReportedCount += 1;
      inputTokenSum += row.inputTokens ?? 0;
      outputTokenSum += row.outputTokens ?? 0;
    } else {
      unavailableTokenCount += 1;
    }

    if (typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0) {
      durations.push(row.durationMs);
    }

    const feat = featureMap.get(row.requestType) ?? {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      providerReportedCount: 0,
      unavailableTokenCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      durations: [],
    };
    feat.totalRequests += 1;
    if (isSuccess) feat.successfulRequests += 1;
    else feat.failedRequests += 1;
    if (hasReportedTokens) {
      feat.providerReportedCount += 1;
      feat.inputTokens += row.inputTokens ?? 0;
      feat.outputTokens += row.outputTokens ?? 0;
    } else {
      feat.unavailableTokenCount += 1;
    }
    if (typeof row.durationMs === 'number' && Number.isFinite(row.durationMs) && row.durationMs >= 0) {
      feat.durations.push(row.durationMs);
    }
    featureMap.set(row.requestType, feat);

    const mod = modelMap.get(row.modelName) ?? {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      providerReportedCount: 0,
      unavailableTokenCount: 0,
      totalTokens: 0,
    };
    mod.totalRequests += 1;
    if (isSuccess) mod.successfulRequests += 1;
    else mod.failedRequests += 1;
    if (hasReportedTokens) {
      mod.providerReportedCount += 1;
      mod.totalTokens += (row.inputTokens ?? 0) + (row.outputTokens ?? 0);
    } else {
      mod.unavailableTokenCount += 1;
    }
    modelMap.set(row.modelName, mod);
  }

  return {
    totalRequests: rows.length,
    successfulRequests,
    failedRequests,
    rateLimitedRequests,
    providerReportedCount,
    unavailableTokenCount,
    totalInputTokens: providerReportedCount > 0 ? inputTokenSum : null,
    totalOutputTokens: providerReportedCount > 0 ? outputTokenSum : null,
    totalTokens: providerReportedCount > 0 ? inputTokenSum + outputTokenSum : null,
    avgDurationMs: computeAverage(durations),
    p95DurationMs: computeP95(durations),
    durationSampleCount: durations.length,
    featureBreakdown: Array.from(featureMap.entries())
      .map(([requestType, f]) => ({
        requestType,
        totalRequests: f.totalRequests,
        successfulRequests: f.successfulRequests,
        failedRequests: f.failedRequests,
        inputTokens: f.providerReportedCount > 0 ? f.inputTokens : null,
        outputTokens: f.providerReportedCount > 0 ? f.outputTokens : null,
        totalTokens: f.providerReportedCount > 0 ? f.inputTokens + f.outputTokens : null,
        unavailableTokenCount: f.unavailableTokenCount,
        avgDurationMs: computeAverage(f.durations),
      }))
      .sort((a, b) => b.totalRequests - a.totalRequests),
    modelBreakdown: Array.from(modelMap.entries())
      .map(([modelName, m]) => ({
        modelName,
        totalRequests: m.totalRequests,
        successfulRequests: m.successfulRequests,
        failedRequests: m.failedRequests,
        totalTokens: m.providerReportedCount > 0 ? m.totalTokens : null,
        unavailableTokenCount: m.unavailableTokenCount,
      }))
      .sort((a, b) => b.totalRequests - a.totalRequests),
    errorBreakdown: Array.from(errorMap.entries())
      .map(([errorCode, count]) => ({ errorCode, count }))
      .sort((a, b) => b.count - a.count),
    pricingNote:
      'Token counts reflect verified provider usage metadata. Requests without provider token telemetry are explicitly recorded as Unavailable, and no synthetic cost estimates are calculated.',
  };
}

export async function fetchAiUsageRows(params: {
  supabase: SupabaseClient;
  organizationId: string;
  filters: AiUsageFilters;
}): Promise<{ rows: AiUsageLogRow[]; missingTable: boolean }> {
  const fromIso = `${params.filters.dateFrom}T00:00:00.000Z`;
  const toIso = `${params.filters.dateTo}T23:59:59.999Z`;

  const applyFilters = (baseQuery: ReturnType<SupabaseClient['from']>, withDurationCols: boolean) => {
    const cols = withDurationCols
      ? 'id, organization_id, user_id, provider, model_name, request_type, input_tokens, output_tokens, token_count_source, request_status, error_code, duration_ms, correlation_id, created_at'
      : 'id, organization_id, user_id, provider, model_name, request_type, input_tokens, output_tokens, token_count_source, request_status, error_code, created_at';

    let q = baseQuery
      .select(cols)
      .eq('organization_id', params.organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso);

    if (params.filters.requestType !== 'all') {
      q = q.eq('request_type', params.filters.requestType);
    }
    if (params.filters.requestStatus !== 'all') {
      q = q.eq('request_status', params.filters.requestStatus);
    }
    if (params.filters.modelName !== 'all') {
      q = q.eq('model_name', params.filters.modelName);
    }
    return q.order('created_at', { ascending: false }).limit(2000);
  };

  let { data, error } = await applyFilters(params.supabase.from('ai_usage_logs'), true);

  if (error && isMissingDurationColumn(error)) {
    const fallback = await applyFilters(params.supabase.from('ai_usage_logs'), false);
    data = fallback.data;
    error = fallback.error;
  }

  if (error) {
    if (isMissingRelationError(error)) {
      return { rows: [], missingTable: true };
    }
    throw new Error('Unable to retrieve AI usage telemetry.');
  }

  const rows: AiUsageLogRow[] = ((data ?? []) as unknown as Array<Record<string, unknown>>).map((r) => {
    const inputTokens = typeof r.input_tokens === 'number' ? r.input_tokens : null;
    const outputTokens = typeof r.output_tokens === 'number' ? r.output_tokens : null;
    const tokenCountSource =
      r.token_count_source === 'provider_reported' ? 'provider_reported' : 'unavailable';
    const totalTokens =
      tokenCountSource === 'provider_reported' && (inputTokens !== null || outputTokens !== null)
        ? (inputTokens ?? 0) + (outputTokens ?? 0)
        : null;

    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      userId: String(r.user_id),
      provider: String(r.provider ?? 'google-gemini'),
      modelName: String(r.model_name),
      requestType: String(r.request_type),
      inputTokens,
      outputTokens,
      totalTokens,
      tokenCountSource,
      requestStatus: r.request_status === 'error' ? 'error' : 'success',
      errorCode: typeof r.error_code === 'string' ? r.error_code : null,
      durationMs: typeof r.duration_ms === 'number' ? r.duration_ms : null,
      correlationId: typeof r.correlation_id === 'string' ? r.correlation_id : null,
      createdAt: String(r.created_at),
    };
  });

  return { rows, missingTable: false };
}

export async function buildOrganizationAnalytics(params: {
  supabase: SupabaseClient;
  organizationId: string;
  organizationName: string;
  role: OrgRole;
  filters: AnalyticsQueryFilters;
}): Promise<OrganizationAnalyticsPayload> {
  const { supabase, organizationId, organizationName, role, filters } = params;
  const canViewFinancialMetrics = role === 'Owner' || role === 'Admin' || role === 'Manager';
  const canExportAnalytics = role === 'Owner' || role === 'Admin' || role === 'Manager';
  const canViewSecurityAuditLogs = role === 'Owner' || role === 'Admin';

  const fromIso = `${filters.dateFrom}T00:00:00.000Z`;
  const toIso = `${filters.dateTo}T23:59:59.999Z`;

  // 1. Orders query with optional status & customer filter
  let ordersQuery = supabase
    .from('orders')
    .select(
      'id, customer_id, order_number, order_date, status, source, total_amount, currency, created_at, customer:customers(company_name, customer_code)'
    )
    .eq('organization_id', organizationId)
    .gte('order_date', filters.dateFrom)
    .lte('order_date', filters.dateTo)
    .limit(3000);

  if (filters.status !== 'all') {
    ordersQuery = ordersQuery.eq('status', filters.status);
  }
  if (filters.customerId) {
    ordersQuery = ordersQuery.eq('customer_id', filters.customerId);
  }

  const [
    ordersRes,
    productsRes,
    invTxRes,
    documentsRes,
    emailSourcesRes,
    workflowsRes,
    validationsRes,
    approvalsRes,
    executionsRes,
    aiUsageResult,
  ] = await Promise.all([
    ordersQuery,
    supabase
      .from('products')
      .select('id, sku, name, unit, stock_quantity, reserved_quantity, minimum_stock_level, is_active')
      .eq('organization_id', organizationId)
      .eq('is_active', true),
    supabase
      .from('inventory_transactions')
      .select('id, transaction_type, quantity, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(3000),
    supabase
      .from('documents')
      .select('id, source_type, processing_status, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    supabase
      .from('email_sources')
      .select('id, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    supabase
      .from('workflow_executions')
      .select('id, status, started_at, completed_at, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    supabase
      .from('order_validation_reports')
      .select('id, overall_status, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    supabase
      .from('approval_requests')
      .select('id, status, execution_state, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    supabase
      .from('automation_executions')
      .select('id, status, started_at, completed_at, created_at')
      .eq('organization_id', organizationId)
      .gte('created_at', fromIso)
      .lte('created_at', toIso)
      .limit(2000),
    fetchAiUsageRows({
      supabase,
      organizationId,
      filters: {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        requestType: 'all',
        requestStatus: 'all',
        modelName: 'all',
      },
    }),
  ]);

  const orderRows = (ordersRes.error ? [] : ordersRes.data ?? []) as Array<Record<string, unknown>>;
  const nonCancelledOrderIds = orderRows
    .filter((o) => o.status !== 'Cancelled')
    .map((o) => String(o.id));

  // Query order_items only for matching non-cancelled orders (chunked to keep query string compact)
  const orderItemsRows: Array<Record<string, unknown>> = [];
  const orderCurrencyById = new Map<string, string>();
  for (const row of orderRows) {
    orderCurrencyById.set(String(row.id), String(row.currency || 'USD'));
  }

  for (let i = 0; i < nonCancelledOrderIds.length; i += 200) {
    const chunk = nonCancelledOrderIds.slice(i, i + 200);
    const { data: itemBatch } = await supabase
      .from('order_items')
      .select('order_id, product_id, product_name_snapshot, sku_snapshot, quantity, line_total')
      .in('order_id', chunk);
    if (Array.isArray(itemBatch)) {
      orderItemsRows.push(...(itemBatch as Array<Record<string, unknown>>));
    }
  }

  const bucketKeys = generateBucketSequence(filters.dateFrom, filters.dateTo, filters.granularity);

  // Order Analytics
  const statusCounts = new Map<string, number>();
  for (const st of ALLOWED_ORDER_STATUSES) {
    statusCounts.set(st, 0);
  }
  const sourceCounts = new Map<string, number>();

  const volumeBucketMap = new Map<
    string,
    { totalOrders: number; processedOrders: number; pendingOrders: number; cancelledOrders: number }
  >();
  for (const key of bucketKeys) {
    volumeBucketMap.set(key, {
      totalOrders: 0,
      processedOrders: 0,
      pendingOrders: 0,
      cancelledOrders: 0,
    });
  }

  let pendingOrders = 0;
  let successfullyProcessedOrders = 0;
  let cancelledOrders = 0;

  // Order value accumulators
  const currencyTotals = new Map<string, { orderCount: number; totalValue: number }>();
  const valueTrendMap = new Map<
    string,
    { orderCount: number; totalsByCurrency: Record<string, number> }
  >();
  for (const key of bucketKeys) {
    valueTrendMap.set(key, { orderCount: 0, totalsByCurrency: {} });
  }

  const customerTotalsMap = new Map<
    string,
    {
      customerId: string;
      companyName: string;
      customerCode: string;
      orderCount: number;
      totalValue: number;
      currency: string;
      lastOrderDate: string;
    }
  >();

  for (const row of orderRows) {
    const status = String(row.status ?? 'Pending');
    const source = String(row.source ?? 'Manual');
    const orderDate = String(row.order_date ?? row.created_at ?? '').slice(0, 10);
    const bucket = toBucketKey(orderDate, filters.granularity);

    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);

    const isPending = ['Draft', 'Pending', 'Confirmed', 'Processing'].includes(status);
    const isProcessed = ['Shipped', 'Delivered'].includes(status);
    const isCancelled = status === 'Cancelled';

    if (isPending) pendingOrders += 1;
    if (isProcessed) successfullyProcessedOrders += 1;
    if (isCancelled) cancelledOrders += 1;

    const vBucket = volumeBucketMap.get(bucket) ?? {
      totalOrders: 0,
      processedOrders: 0,
      pendingOrders: 0,
      cancelledOrders: 0,
    };
    vBucket.totalOrders += 1;
    if (isProcessed) vBucket.processedOrders += 1;
    if (isPending) vBucket.pendingOrders += 1;
    if (isCancelled) vBucket.cancelledOrders += 1;
    volumeBucketMap.set(bucket, vBucket);

    if (!isCancelled) {
      const currency = String(row.currency || 'USD').toUpperCase();
      const totalAmount = Number(row.total_amount ?? 0);
      const safeAmount = Number.isFinite(totalAmount) ? totalAmount : 0;

      const curEntry = currencyTotals.get(currency) ?? { orderCount: 0, totalValue: 0 };
      curEntry.orderCount += 1;
      curEntry.totalValue += safeAmount;
      currencyTotals.set(currency, curEntry);

      const vt = valueTrendMap.get(bucket) ?? { orderCount: 0, totalsByCurrency: {} };
      vt.orderCount += 1;
      vt.totalsByCurrency[currency] =
        Math.round(((vt.totalsByCurrency[currency] ?? 0) + safeAmount) * 100) / 100;
      valueTrendMap.set(bucket, vt);

      const customerId = String(row.customer_id ?? '');
      if (customerId) {
        const customerObj = Array.isArray(row.customer)
          ? (row.customer[0] as Record<string, unknown> | undefined)
          : (row.customer as Record<string, unknown> | null);
        const existingCust = customerTotalsMap.get(`${customerId}:${currency}`) ?? {
          customerId,
          companyName: String(customerObj?.company_name ?? 'Customer'),
          customerCode: String(customerObj?.customer_code ?? '—'),
          orderCount: 0,
          totalValue: 0,
          currency,
          lastOrderDate: orderDate,
        };
        existingCust.orderCount += 1;
        existingCust.totalValue = Math.round((existingCust.totalValue + safeAmount) * 100) / 100;
        if (orderDate > existingCust.lastOrderDate) {
          existingCust.lastOrderDate = orderDate;
        }
        customerTotalsMap.set(`${customerId}:${currency}`, existingCust);
      }
    }
  }

  const currencyBreakdownRaw = Array.from(currencyTotals.entries())
    .map(([currency, stats]) => ({
      currency,
      orderCount: stats.orderCount,
      totalValue: Math.round(stats.totalValue * 100) / 100,
      averageValue:
        stats.orderCount > 0 ? Math.round((stats.totalValue / stats.orderCount) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.orderCount - a.orderCount || b.totalValue - a.totalValue);

  const primaryCurrency = currencyBreakdownRaw[0]?.currency ?? 'USD';
  const hasMixedCurrencies = currencyBreakdownRaw.length > 1;
  const nonCancelledOrderCount = nonCancelledOrderIds.length;
  const primaryTotalValue =
    currencyBreakdownRaw.length === 1
      ? currencyBreakdownRaw[0].totalValue
      : currencyBreakdownRaw.length === 0
        ? 0
        : currencyBreakdownRaw[0].totalValue;
  const primaryAverageValue =
    currencyBreakdownRaw.length === 1
      ? currencyBreakdownRaw[0].averageValue
      : currencyBreakdownRaw.length === 0
        ? 0
        : currencyBreakdownRaw[0].averageValue;

  // Inventory Analytics
  const productRows = (productsRes.error ? [] : productsRes.data ?? []) as Array<Record<string, unknown>>;
  let lowStockProductsCount = 0;
  let outOfStockProductsCount = 0;
  let totalOnHandUnits = 0;
  let totalReservedUnits = 0;
  const lowStockProducts: OrganizationAnalyticsPayload['inventoryAnalytics']['lowStockProducts'] = [];

  for (const p of productRows) {
    const stock = Number(p.stock_quantity ?? 0);
    const reserved = Number(p.reserved_quantity ?? 0);
    const minLevel = Number(p.minimum_stock_level ?? 0);
    const available = stock - reserved;
    totalOnHandUnits += stock;
    totalReservedUnits += reserved;

    if (available <= 0) {
      outOfStockProductsCount += 1;
    }
    if (available <= minLevel) {
      lowStockProductsCount += 1;
      lowStockProducts.push({
        id: String(p.id),
        sku: String(p.sku),
        name: String(p.name),
        availableQuantity: available,
        minimumStockLevel: minLevel,
        unit: String(p.unit ?? 'unit'),
      });
    }
  }
  lowStockProducts.sort((a, b) => a.availableQuantity - b.availableQuantity);

  const invTxRows = (invTxRes.error ? [] : invTxRes.data ?? []) as Array<Record<string, unknown>>;
  const movementSummary = {
    stockInUnits: 0,
    stockOutUnits: 0,
    netAdjustmentUnits: 0,
    reservedUnits: 0,
    releasedUnits: 0,
    totalTransactions: invTxRows.length,
  };
  const movementTrendMap = new Map<
    string,
    { stockIn: number; stockOut: number; adjustments: number; reservations: number }
  >();
  for (const key of bucketKeys) {
    movementTrendMap.set(key, { stockIn: 0, stockOut: 0, adjustments: 0, reservations: 0 });
  }

  for (const tx of invTxRows) {
    const type = String(tx.transaction_type ?? '');
    const qty = Number(tx.quantity ?? 0);
    const bucket = toBucketKey(String(tx.created_at ?? ''), filters.granularity);
    const mBucket = movementTrendMap.get(bucket) ?? {
      stockIn: 0,
      stockOut: 0,
      adjustments: 0,
      reservations: 0,
    };

    if (type === 'Stock In') {
      movementSummary.stockInUnits += Math.abs(qty);
      mBucket.stockIn += Math.abs(qty);
    } else if (type === 'Stock Out') {
      movementSummary.stockOutUnits += Math.abs(qty);
      mBucket.stockOut += Math.abs(qty);
    } else if (type === 'Adjustment') {
      movementSummary.netAdjustmentUnits += qty;
      mBucket.adjustments += Math.abs(qty);
    } else if (type === 'Order Reservation') {
      movementSummary.reservedUnits += Math.abs(qty);
      mBucket.reservations += Math.abs(qty);
    } else if (type === 'Reservation Release') {
      movementSummary.releasedUnits += Math.abs(qty);
    }
    movementTrendMap.set(bucket, mBucket);
  }

  const productAggMap = new Map<
    string,
    {
      productId: string | null;
      sku: string;
      productName: string;
      totalQuantity: number;
      orderIds: Set<string>;
      totalValue: number;
      currency: string;
    }
  >();

  for (const item of orderItemsRows) {
    const productId = typeof item.product_id === 'string' ? item.product_id : null;
    const sku = String(item.sku_snapshot ?? 'SKU');
    const productName = String(item.product_name_snapshot ?? 'Product');
    const currency = orderCurrencyById.get(String(item.order_id)) ?? 'USD';
    const key = `${productId ?? sku}:${currency}`;

    const agg = productAggMap.get(key) ?? {
      productId,
      sku,
      productName,
      totalQuantity: 0,
      orderIds: new Set<string>(),
      totalValue: 0,
      currency,
    };
    agg.totalQuantity += Number(item.quantity ?? 0);
    agg.orderIds.add(String(item.order_id));
    agg.totalValue = Math.round((agg.totalValue + Number(item.line_total ?? 0)) * 100) / 100;
    productAggMap.set(key, agg);
  }

  // AI Automation Analytics (graceful when Part 6-8 tables are not migrated yet)
  const missingAutomationModules = [
    documentsRes.error,
    workflowsRes.error,
    validationsRes.error,
    approvalsRes.error,
    executionsRes.error,
  ].some((e) => isMissingRelationError(e));

  const documentRows = (documentsRes.error ? [] : documentsRes.data ?? []) as Array<Record<string, unknown>>;
  const emailSourceRows = (emailSourcesRes.error ? [] : emailSourcesRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const workflowRows = (workflowsRes.error ? [] : workflowsRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const validationRows = (validationsRes.error ? [] : validationsRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const approvalRows = (approvalsRes.error ? [] : approvalsRes.data ?? []) as Array<
    Record<string, unknown>
  >;
  const executionRows = (executionsRes.error ? [] : executionsRes.data ?? []) as Array<
    Record<string, unknown>
  >;

  const documentsProcessed = documentRows.length;
  const emailDocumentsCount = documentRows.filter((d) => d.source_type === 'email').length;
  const emailOrdersProcessed = Math.max(emailSourceRows.length, emailDocumentsCount);
  const successfulExtractions = documentRows.filter(
    (d) => d.processing_status === 'Completed'
  ).length;
  const failedExtractions = documentRows.filter((d) => d.processing_status === 'Failed').length;

  const validationOutcomes = {
    total: validationRows.length,
    passed: validationRows.filter((v) => v.overall_status === 'Passed').length,
    passedWithWarnings: validationRows.filter((v) => v.overall_status === 'Passed with Warnings').length,
    needsReview: validationRows.filter((v) => v.overall_status === 'Needs Review').length,
    failed: validationRows.filter((v) => v.overall_status === 'Failed').length,
  };

  const approvedProposals = approvalRows.filter((a) => a.status === 'Approved').length;
  const rejectedProposals = approvalRows.filter((a) => a.status === 'Rejected').length;
  const proposalsRequiringReview = approvalRows.filter(
    (a) =>
      a.status === 'Pending Review' ||
      a.status === 'Changes Requested' ||
      a.status === 'Needs Clarification'
  ).length;

  const execSucceeded = executionRows.filter(
    (e) => e.status === 'Completed' || e.status === 'Succeeded'
  ).length;
  const execFailed = executionRows.filter((e) => e.status === 'Failed').length;
  const execBlocked = executionRows.filter((e) => e.status === 'Blocked').length;
  const execTotal = executionRows.length;
  const execSuccessRate =
    execTotal > 0 ? Math.round((execSucceeded / execTotal) * 1000) / 10 : null;

  const workflowDurations = workflowRows
    .map((w) => computeDurationBetweenIso(w.started_at, w.completed_at))
    .filter((v): v is number => v !== null);
  const executionDurations = executionRows
    .map((e) => computeDurationBetweenIso(e.started_at, e.completed_at))
    .filter((v): v is number => v !== null);

  const aiUsageSummary = aggregateAiUsageSummary(aiUsageResult.rows);

  return {
    organizationId,
    organizationName,
    generatedAt: new Date().toISOString(),
    filters,
    permissions: {
      role,
      canViewFinancialMetrics,
      canExportAnalytics,
      canViewSecurityAuditLogs,
    },
    orderAnalytics: {
      totalOrders: orderRows.length,
      pendingOrders,
      successfullyProcessedOrders,
      cancelledOrders,
      approvedProposalsCount: approvedProposals,
      rejectedProposalsCount: rejectedProposals,
      executedAutomationOrdersCount: execSucceeded,
      failedOrderProcessingCount: execFailed + execBlocked,
      ordersByStatus: Array.from(statusCounts.entries()).map(([status, count]) => ({
        status,
        count,
      })),
      ordersBySource: Array.from(sourceCounts.entries())
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
      volumeTrend: bucketKeys.map((bucket) => {
        const stats = volumeBucketMap.get(bucket) ?? {
          totalOrders: 0,
          processedOrders: 0,
          pendingOrders: 0,
          cancelledOrders: 0,
        };
        return {
          bucket,
          label: formatBucketLabel(bucket, filters.granularity),
          ...stats,
        };
      }),
    },
    orderValueAnalytics: {
      restricted: !canViewFinancialMetrics,
      metricDefinition:
        'Committed Order Value represents non-cancelled order totals in your workspace. It does not reflect settled invoices or cash collection.',
      nonCancelledOrderCount,
      primaryCurrency,
      hasMixedCurrencies,
      totalOrderValue: canViewFinancialMetrics ? primaryTotalValue : null,
      averageOrderValue: canViewFinancialMetrics ? primaryAverageValue : null,
      currencyBreakdown: canViewFinancialMetrics ? currencyBreakdownRaw : [],
      valueTrend: canViewFinancialMetrics
        ? bucketKeys.map((bucket) => {
            const entry = valueTrendMap.get(bucket) ?? { orderCount: 0, totalsByCurrency: {} };
            return {
              bucket,
              label: formatBucketLabel(bucket, filters.granularity),
              orderCount: entry.orderCount,
              primaryCurrencyValue: entry.totalsByCurrency[primaryCurrency] ?? 0,
              totalsByCurrency: entry.totalsByCurrency,
            };
          })
        : [],
      topCustomers: Array.from(customerTotalsMap.values())
        .sort((a, b) => b.orderCount - a.orderCount || b.totalValue - a.totalValue)
        .slice(0, 8)
        .map((c) => ({
          customerId: c.customerId,
          companyName: c.companyName,
          customerCode: c.customerCode,
          orderCount: c.orderCount,
          totalValue: canViewFinancialMetrics ? c.totalValue : null,
          currency: c.currency,
          lastOrderDate: c.lastOrderDate,
        })),
    },
    inventoryAnalytics: {
      activeProductsCount: productRows.length,
      lowStockProductsCount,
      outOfStockProductsCount,
      totalOnHandUnits,
      totalReservedUnits,
      movementSummary,
      movementTrend: bucketKeys.map((bucket) => {
        const entry = movementTrendMap.get(bucket) ?? {
          stockIn: 0,
          stockOut: 0,
          adjustments: 0,
          reservations: 0,
        };
        return {
          bucket,
          label: formatBucketLabel(bucket, filters.granularity),
          ...entry,
        };
      }),
      lowStockProducts: lowStockProducts.slice(0, 10),
      topOrderedProducts: Array.from(productAggMap.values())
        .sort((a, b) => b.totalQuantity - a.totalQuantity)
        .slice(0, 8)
        .map((p) => ({
          productId: p.productId,
          sku: p.sku,
          productName: p.productName,
          totalQuantity: p.totalQuantity,
          orderCount: p.orderIds.size,
          totalValue: canViewFinancialMetrics ? p.totalValue : null,
          currency: p.currency,
        })),
    },
    aiAutomationAnalytics: {
      modulesAvailable: !missingAutomationModules,
      documentsProcessed,
      emailOrdersProcessed,
      successfulExtractions,
      failedExtractions,
      validationOutcomes,
      proposalsRequiringReview,
      approvedProposals,
      rejectedProposals,
      automationExecutions: {
        total: execTotal,
        succeeded: execSucceeded,
        failed: execFailed,
        blocked: execBlocked,
        successRatePercent: execSuccessRate,
      },
      processingTimeStats: {
        workflowAvgDurationMs: computeAverage(workflowDurations),
        workflowSampleCount: workflowDurations.length,
        automationAvgDurationMs: computeAverage(executionDurations),
        automationSampleCount: executionDurations.length,
        aiAvgDurationMs: aiUsageSummary.avgDurationMs,
        aiSampleCount: aiUsageSummary.durationSampleCount,
      },
    },
    aiUsageSummary,
  };
}
