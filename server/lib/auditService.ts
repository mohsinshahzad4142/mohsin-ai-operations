import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingRelationError, sanitizeSearchFilter } from './businessValidation.ts';
import type { OrgRole } from '../middleware/authMiddleware.ts';

export type AuditCategory =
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

export type AuditOutcome = 'success' | 'failure' | 'warning' | 'info';
export type AuditActorRole = OrgRole | 'System' | 'Anonymous';

export interface AuditLogInput {
  supabase?: SupabaseClient;
  organizationId?: string | null;
  actorUserId?: string | null;
  actorRole?: AuditActorRole | null;
  category: AuditCategory;
  eventType: string;
  entityType: string;
  entityId?: string | null;
  outcome: AuditOutcome;
  summary: string;
  metadata?: Record<string, unknown>;
  correlationId?: string | null;
}

export interface AuditLogEntry {
  id: string;
  organization_id: string | null;
  actor_user_id: string | null;
  actor_role: string | null;
  actor_name: string | null;
  category: AuditCategory;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  outcome: AuditOutcome;
  summary: string;
  metadata: Record<string, unknown>;
  correlation_id: string | null;
  created_at: string;
}

export const ALLOWED_AUDIT_CATEGORIES = new Set<AuditCategory>([
  'auth',
  'security',
  'organization',
  'customer',
  'product',
  'inventory',
  'order',
  'document',
  'ai',
  'workflow',
  'approval',
  'automation',
  'export',
]);

export const ALLOWED_AUDIT_OUTCOMES = new Set<AuditOutcome>([
  'success',
  'failure',
  'warning',
  'info',
]);

const FORBIDDEN_METADATA_KEY_PATTERN =
  /password|secret|token|api_?key|authorization|cookie|service_?role|email_?body|raw_?text|source_?text|extracted_?data|prompt|credit_?card|ssn|tax_?number|billing_?address|shipping_?address/i;

const EMAIL_IN_TEXT_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

function redactStringValue(raw: string, maxLen = 300): string {
  const cleaned = raw.replace(/Bearer\s+[a-z0-9\-_.]+/gi, 'Bearer [REDACTED]');
  return cleaned.replace(EMAIL_IN_TEXT_PATTERN, (match) => {
    const [local, domain] = match.split('@');
    if (!local || !domain) return '[redacted-email]';
    const visible = local.slice(0, 2);
    return `${visible}***@${domain}`;
  }).slice(0, maxLen);
}

function sanitizeMetadataValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return redactStringValue(value, 280);
  if (depth >= 3) return '[truncated]';

  if (Array.isArray(value)) {
    return value.slice(0, 15).map((item) => sanitizeMetadataValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 25);
    for (const [k, v] of entries) {
      if (FORBIDDEN_METADATA_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeMetadataValue(v, depth + 1);
      }
    }
    return out;
  }

  return null;
}

export function sanitizeAuditMetadata(raw: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const sanitized = sanitizeMetadataValue(raw, 0);
  return sanitized && typeof sanitized === 'object' && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : {};
}

export class AuditServiceError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 500) {
    super(message);
    this.name = 'AuditServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export class OrganizationAuditService {
  private readonly memoryBufferByOrg = new Map<string, AuditLogEntry[]>();

  async recordEvent(input: AuditLogInput): Promise<AuditLogEntry> {
    const now = new Date().toISOString();
    const id = randomUUID();
    const sanitizedMetadata = sanitizeAuditMetadata(input.metadata);
    const cleanSummary = redactStringValue(input.summary.trim() || input.eventType, 480);
    const cleanEventType = input.eventType.trim().slice(0, 80);
    const cleanEntityType = input.entityType.trim().slice(0, 80);

    const entry: AuditLogEntry = {
      id,
      organization_id: input.organizationId ?? null,
      actor_user_id: input.actorUserId ?? null,
      actor_role: input.actorRole ?? null,
      actor_name: null,
      category: input.category,
      event_type: cleanEventType,
      entity_type: cleanEntityType,
      entity_id: input.entityId ? String(input.entityId).slice(0, 120) : null,
      outcome: input.outcome,
      summary: cleanSummary,
      metadata: sanitizedMetadata,
      correlation_id: input.correlationId ? String(input.correlationId).slice(0, 80) : null,
      created_at: now,
    };

    const bufferKey = input.organizationId ?? '__global__';
    const existing = this.memoryBufferByOrg.get(bufferKey) ?? [];
    existing.unshift(entry);
    if (existing.length > 100) existing.length = 100;
    this.memoryBufferByOrg.set(bufferKey, existing);

    if (input.supabase) {
      const { error } = await input.supabase.from('audit_logs').insert({
        id: entry.id,
        organization_id: entry.organization_id,
        actor_user_id: entry.actor_user_id,
        actor_role: entry.actor_role,
        category: entry.category,
        event_type: entry.event_type,
        entity_type: entry.entity_type,
        entity_id: entry.entity_id,
        outcome: entry.outcome,
        summary: entry.summary,
        metadata: entry.metadata,
        correlation_id: entry.correlation_id,
        created_at: entry.created_at,
      });

      if (error && !isMissingRelationError(error)) {
        console.warn('[audit-service] Audit log write skipped:', error.code ?? 'error');
      }
    }

    return entry;
  }

  getBufferedEvents(organizationId: string): AuditLogEntry[] {
    return [...(this.memoryBufferByOrg.get(organizationId) ?? [])];
  }

  async listAuditLogs(params: {
    supabase: SupabaseClient;
    organizationId: string;
    callerRole: OrgRole;
    page: number;
    pageSize: number;
    from: number;
    to: number;
    search?: string;
    category?: string;
    outcome?: string;
    actorUserId?: string;
    entityType?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<{
    items: AuditLogEntry[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
    canViewSecurityEvents: boolean;
    canExport: boolean;
  }> {
    const canViewSecurityEvents = params.callerRole === 'Owner' || params.callerRole === 'Admin';
    const canExport =
      params.callerRole === 'Owner' ||
      params.callerRole === 'Admin' ||
      params.callerRole === 'Manager';

    if (params.category === 'security' && !canViewSecurityEvents) {
      return {
        items: [],
        total: 0,
        page: params.page,
        pageSize: params.pageSize,
        totalPages: 1,
        canViewSecurityEvents,
        canExport,
      };
    }

    let query = params.supabase
      .from('audit_logs')
      .select('*', { count: 'exact' })
      .eq('organization_id', params.organizationId);

    if (!canViewSecurityEvents) {
      query = query.neq('category', 'security');
    }

    if (
      params.category &&
      params.category !== 'all' &&
      ALLOWED_AUDIT_CATEGORIES.has(params.category as AuditCategory)
    ) {
      query = query.eq('category', params.category);
    }

    if (
      params.outcome &&
      params.outcome !== 'all' &&
      ALLOWED_AUDIT_OUTCOMES.has(params.outcome as AuditOutcome)
    ) {
      query = query.eq('outcome', params.outcome);
    }

    if (params.actorUserId) {
      query = query.eq('actor_user_id', params.actorUserId);
    }

    if (params.entityType && params.entityType !== 'all') {
      query = query.eq('entity_type', params.entityType.slice(0, 80));
    }

    if (params.dateFrom && /^\d{4}-\d{2}-\d{2}$/.test(params.dateFrom)) {
      query = query.gte('created_at', `${params.dateFrom}T00:00:00.000Z`);
    }

    if (params.dateTo && /^\d{4}-\d{2}-\d{2}$/.test(params.dateTo)) {
      query = query.lte('created_at', `${params.dateTo}T23:59:59.999Z`);
    }

    const cleanSearch = sanitizeSearchFilter(params.search);
    if (cleanSearch) {
      query = query.or(
        `event_type.ilike.%${cleanSearch}%,entity_type.ilike.%${cleanSearch}%,summary.ilike.%${cleanSearch}%,entity_id.ilike.%${cleanSearch}%`
      );
    }

    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(params.from, params.to);

    if (error) {
      if (isMissingRelationError(error)) {
        throw new AuditServiceError(
          'MIGRATIONS_PENDING',
          'Audit logging tables have not been migrated yet. Run migration 0010_analytics_audit_security_hardening.sql.',
          503
        );
      }
      throw new AuditServiceError(
        'AUDIT_LOGS_FETCH_FAILED',
        'Unable to retrieve organization audit logs.',
        500
      );
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    const actorIds = Array.from(
      new Set(
        rows
          .map((r) => (typeof r.actor_user_id === 'string' ? r.actor_user_id : null))
          .filter((v): v is string => Boolean(v))
      )
    );

    const profileMap = new Map<string, string>();
    if (actorIds.length > 0) {
      const { data: profiles } = await params.supabase
        .from('profiles')
        .select('id, full_name, email')
        .in('id', actorIds);

      for (const p of profiles ?? []) {
        const displayName =
          typeof p.full_name === 'string' && p.full_name.trim()
            ? p.full_name.trim()
            : typeof p.email === 'string'
              ? p.email
              : 'Team Member';
        profileMap.set(String(p.id), displayName);
      }
    }

    const items: AuditLogEntry[] = rows.map((row) => {
      const actorId = typeof row.actor_user_id === 'string' ? row.actor_user_id : null;
      return {
        id: String(row.id),
        organization_id: typeof row.organization_id === 'string' ? row.organization_id : null,
        actor_user_id: actorId,
        actor_role: typeof row.actor_role === 'string' ? row.actor_role : null,
        actor_name: actorId
          ? profileMap.get(actorId) ?? `User ${actorId.slice(0, 8)}`
          : row.actor_role === 'System'
            ? 'System'
            : 'Anonymous',
        category: row.category as AuditCategory,
        event_type: String(row.event_type),
        entity_type: String(row.entity_type),
        entity_id: typeof row.entity_id === 'string' ? row.entity_id : null,
        outcome: (row.outcome as AuditOutcome) ?? 'info',
        summary: String(row.summary),
        metadata:
          row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
            ? (row.metadata as Record<string, unknown>)
            : {},
        correlation_id: typeof row.correlation_id === 'string' ? row.correlation_id : null,
        created_at: String(row.created_at),
      };
    });

    const total = count ?? 0;
    return {
      items,
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
      canViewSecurityEvents,
      canExport,
    };
  }
}

export const defaultAuditService = new OrganizationAuditService();
