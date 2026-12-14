-- Part 9 Migration 0010: Analytics Indexes, AI Usage Latency, Append-Only Audit Logs & Security Hardening

-- 1. Extend Part 5 public.ai_usage_logs with execution latency and correlation metadata (non-destructive)
ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  ADD COLUMN IF NOT EXISTS correlation_id TEXT;

ALTER TABLE public.ai_usage_logs
  DROP CONSTRAINT IF EXISTS ai_usage_logs_request_type_check;

ALTER TABLE public.ai_usage_logs
  ADD CONSTRAINT ai_usage_logs_request_type_check
  CHECK (
    request_type IN (
      'chat',
      'general_assistance',
      'order_extraction',
      'order_validation',
      'document_extraction',
      'product_identification',
      'customer_analysis',
      'inventory_analysis',
      'operation_summary'
    )
  );

CREATE INDEX IF NOT EXISTS idx_ai_usage_org_type_created
  ON public.ai_usage_logs (organization_id, request_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_org_status_created
  ON public.ai_usage_logs (organization_id, request_status, created_at DESC);

-- 2. Performance indexes for Part 9 organization analytics queries
CREATE INDEX IF NOT EXISTS idx_orders_org_date_status
  ON public.orders (organization_id, order_date DESC, status);

CREATE INDEX IF NOT EXISTS idx_inventory_tx_org_created_type
  ON public.inventory_transactions (organization_id, created_at DESC, transaction_type);

CREATE INDEX IF NOT EXISTS idx_approval_requests_org_created
  ON public.approval_requests (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_executions_org_status_created
  ON public.automation_executions (organization_id, status, created_at DESC);

-- 3. Append-only immutability trigger function for audit/telemetry records
CREATE OR REPLACE FUNCTION public.prevent_append_only_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in % are append-only and cannot be modified.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_usage_logs_append_only ON public.ai_usage_logs;
CREATE TRIGGER trg_ai_usage_logs_append_only
  BEFORE UPDATE ON public.ai_usage_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();

-- 4. Comprehensive Append-Only Organization & Security Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role TEXT CHECK (
    actor_role IS NULL
    OR actor_role IN ('Owner', 'Admin', 'Manager', 'Member', 'System', 'Anonymous')
  ),
  category TEXT NOT NULL CHECK (
    category IN (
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
      'export'
    )
  ),
  event_type TEXT NOT NULL CHECK (char_length(trim(event_type)) BETWEEN 2 AND 80),
  entity_type TEXT NOT NULL CHECK (char_length(trim(entity_type)) BETWEEN 2 AND 80),
  entity_id TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure', 'warning', 'info')),
  summary TEXT NOT NULL CHECK (char_length(trim(summary)) BETWEEN 1 AND 500),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  correlation_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created
  ON public.audit_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_category_created
  ON public.audit_logs (organization_id, category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_outcome_created
  ON public.audit_logs (organization_id, outcome, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_org_entity_created
  ON public.audit_logs (organization_id, entity_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created
  ON public.audit_logs (actor_user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
  BEFORE UPDATE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();

-- 5. Row Level Security & Privilege Hardening on Audit & Append-Only Tables
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_logs_select_authorized ON public.audit_logs;
CREATE POLICY audit_logs_select_authorized
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    (
      organization_id IS NOT NULL
      AND public.is_org_member(organization_id)
      AND (
        category <> 'security'
        OR public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
      )
    )
    OR (
      organization_id IS NULL
      AND actor_user_id IS NOT NULL
      AND actor_user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS audit_logs_insert_authenticated ON public.audit_logs;
CREATE POLICY audit_logs_insert_authenticated
  ON public.audit_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (actor_user_id IS NULL OR actor_user_id = auth.uid())
    AND (organization_id IS NULL OR public.is_org_member(organization_id))
  );

-- Explicitly deny direct UPDATE/DELETE from authenticated and anonymous roles on append-only logs
REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.ai_usage_logs FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.extraction_events FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.workflow_step_logs FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.approval_decisions FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.approval_comments FROM authenticated, anon;
REVOKE UPDATE, DELETE ON public.order_execution_records FROM authenticated, anon;

-- Ensure existing Part 6/7/8 append-only tables cannot be updated either
DROP TRIGGER IF EXISTS trg_extraction_events_append_only ON public.extraction_events;
CREATE TRIGGER trg_extraction_events_append_only
  BEFORE UPDATE ON public.extraction_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();

DROP TRIGGER IF EXISTS trg_workflow_step_logs_append_only ON public.workflow_step_logs;
CREATE TRIGGER trg_workflow_step_logs_append_only
  BEFORE UPDATE ON public.workflow_step_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();

DROP TRIGGER IF EXISTS trg_approval_decisions_append_only ON public.approval_decisions;
CREATE TRIGGER trg_approval_decisions_append_only
  BEFORE UPDATE ON public.approval_decisions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();

DROP TRIGGER IF EXISTS trg_approval_comments_append_only ON public.approval_comments;
CREATE TRIGGER trg_approval_comments_append_only
  BEFORE UPDATE ON public.approval_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_append_only_update();
