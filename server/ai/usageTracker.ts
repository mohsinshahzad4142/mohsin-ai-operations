import type { SupabaseClient } from '@supabase/supabase-js';
import { isMissingRelationError } from '../lib/businessValidation.ts';
import type {
  AiAnalysisCategory,
  AiUsageMetadataSummary,
  AiUsageRecord,
  AiUsageTracker,
} from './types.ts';

function toSummary(record: AiUsageRecord): AiUsageMetadataSummary {
  return {
    requestId: record.requestId,
    model: record.modelName,
    requestType: record.requestType,
    inputTokens: record.inputTokens,
    outputTokens: record.outputTokens,
    tokenCountSource: record.tokenCountSource,
    status: record.requestStatus,
    durationMs: record.durationMs ?? null,
    correlationId: record.correlationId ?? null,
    timestamp: record.createdAt,
  };
}

function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST204' ||
    error.code === '42703' ||
    Boolean(error.message && /duration_ms|correlation_id|schema cache|column/i.test(error.message))
  );
}

export class OrganizationAiUsageTracker implements AiUsageTracker {
  private readonly recordsByOrg = new Map<string, AiUsageRecord[]>();

  async recordUsage(record: AiUsageRecord, supabase?: SupabaseClient): Promise<void> {
    const existing = this.recordsByOrg.get(record.organizationId) ?? [];
    existing.unshift(record);
    if (existing.length > 50) {
      existing.length = 50;
    }
    this.recordsByOrg.set(record.organizationId, existing);

    if (!supabase) return;

    const basePayload = {
      id: record.requestId,
      organization_id: record.organizationId,
      user_id: record.userId,
      provider: record.provider,
      model_name: record.modelName,
      request_type: record.requestType,
      input_tokens: record.inputTokens,
      output_tokens: record.outputTokens,
      token_count_source: record.tokenCountSource,
      request_status: record.requestStatus,
      error_code: record.errorCode,
      created_at: record.createdAt,
    };

    const { error } = await supabase.from('ai_usage_logs').insert({
      ...basePayload,
      duration_ms: typeof record.durationMs === 'number' ? Math.max(0, Math.round(record.durationMs)) : null,
      correlation_id: record.correlationId ?? null,
    });

    if (error && isMissingColumnError(error)) {
      const { error: fallbackError } = await supabase.from('ai_usage_logs').insert(basePayload);
      if (fallbackError && !isMissingRelationError(fallbackError)) {
        console.warn('[ai-usage-tracker] Failed to persist AI usage metadata row:', fallbackError.code);
      }
      return;
    }

    if (error && !isMissingRelationError(error)) {
      // Usage metadata persistence must not fail the primary operational response.
      console.warn('[ai-usage-tracker] Failed to persist AI usage metadata row:', error.code);
    }
  }

  async listRecentUsage(
    organizationId: string,
    limit: number,
    supabase?: SupabaseClient
  ): Promise<AiUsageMetadataSummary[]> {
    const safeLimit = Math.min(25, Math.max(1, limit));

    if (supabase) {
      let { data, error } = await supabase
        .from('ai_usage_logs')
        .select(
          'id, model_name, request_type, input_tokens, output_tokens, token_count_source, request_status, duration_ms, correlation_id, created_at'
        )
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false })
        .limit(safeLimit);

      if (error && isMissingColumnError(error)) {
        const fallback = await supabase
          .from('ai_usage_logs')
          .select(
            'id, model_name, request_type, input_tokens, output_tokens, token_count_source, request_status, created_at'
          )
          .eq('organization_id', organizationId)
          .order('created_at', { ascending: false })
          .limit(safeLimit);
        data = fallback.data as typeof data;
        error = fallback.error;
      }

      if (!error && Array.isArray(data)) {
        return data.map((row) => ({
          requestId: String(row.id),
          model: String(row.model_name),
          requestType: row.request_type as AiAnalysisCategory | 'chat' | 'order_validation',
          inputTokens: typeof row.input_tokens === 'number' ? row.input_tokens : null,
          outputTokens: typeof row.output_tokens === 'number' ? row.output_tokens : null,
          tokenCountSource:
            row.token_count_source === 'provider_reported' ? 'provider_reported' : 'unavailable',
          status: row.request_status === 'error' ? 'error' : 'success',
          durationMs: typeof row.duration_ms === 'number' ? row.duration_ms : null,
          correlationId: typeof row.correlation_id === 'string' ? row.correlation_id : null,
          timestamp: String(row.created_at),
        }));
      }
    }

    const cached = this.recordsByOrg.get(organizationId) ?? [];
    return cached.slice(0, safeLimit).map(toSummary);
  }
}

export const defaultAiUsageTracker = new OrganizationAiUsageTracker();
