-- Part 7 Migration 0008: Order Validation Reports, Modular Agent Workflow Engine & Step History

-- 0. Extend Part 5 ai_usage_logs.request_type check to include Part 7 'order_validation'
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
      'product_identification',
      'customer_analysis',
      'inventory_analysis',
      'operation_summary'
    )
  );

-- 1. Workflow definitions (organization-scoped modular workflow templates)
CREATE TABLE IF NOT EXISTS public.workflow_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_key TEXT NOT NULL CHECK (char_length(trim(workflow_key)) BETWEEN 2 AND 80),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 150),
  description TEXT,
  stages JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_workflow_definitions_org_key UNIQUE (organization_id, workflow_key)
);

CREATE INDEX IF NOT EXISTS idx_workflow_definitions_org
  ON public.workflow_definitions (organization_id, is_active);

DROP TRIGGER IF EXISTS trg_workflow_definitions_updated_at ON public.workflow_definitions;
CREATE TRIGGER trg_workflow_definitions_updated_at
  BEFORE UPDATE ON public.workflow_definitions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Workflow executions (traceable lifecycle per organization, document, and extraction)
CREATE TABLE IF NOT EXISTS public.workflow_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_definition_id UUID REFERENCES public.workflow_definitions(id) ON DELETE SET NULL,
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  extraction_id UUID NOT NULL REFERENCES public.document_extractions(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL DEFAULT 1 CHECK (extraction_version >= 1),
  idempotency_key TEXT NOT NULL CHECK (char_length(trim(idempotency_key)) BETWEEN 4 AND 180),
  current_stage TEXT NOT NULL DEFAULT 'Received' CHECK (
    current_stage IN (
      'Received',
      'Extraction Ready',
      'Validating',
      'Validated',
      'Needs Review',
      'Rejected',
      'Failed'
    )
  ),
  status TEXT NOT NULL DEFAULT 'Received' CHECK (
    status IN (
      'Received',
      'Extraction Ready',
      'Validating',
      'Validated',
      'Needs Review',
      'Rejected',
      'Failed'
    )
  ),
  attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  failure_code TEXT,
  failure_message TEXT,
  triggered_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_workflow_executions_org_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_workflow_executions_org_created
  ON public.workflow_executions (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workflow_executions_doc_created
  ON public.workflow_executions (document_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workflow_executions_org_status
  ON public.workflow_executions (organization_id, status);

-- Prevent duplicate concurrent active workflow executions on the same document
CREATE UNIQUE INDEX IF NOT EXISTS uq_workflow_executions_active_doc
  ON public.workflow_executions (organization_id, document_id)
  WHERE status IN ('Received', 'Extraction Ready', 'Validating');

DROP TRIGGER IF EXISTS trg_workflow_executions_updated_at ON public.workflow_executions;
CREATE TRIGGER trg_workflow_executions_updated_at
  BEFORE UPDATE ON public.workflow_executions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Workflow step logs (agent execution audit trail)
CREATE TABLE IF NOT EXISTS public.workflow_step_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_execution_id UUID NOT NULL REFERENCES public.workflow_executions(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (
    stage IN (
      'Received',
      'Extraction Ready',
      'Validating',
      'Validated',
      'Needs Review',
      'Rejected',
      'Failed'
    )
  ),
  agent_name TEXT NOT NULL CHECK (char_length(trim(agent_name)) BETWEEN 2 AND 80),
  step_status TEXT NOT NULL CHECK (
    step_status IN ('Started', 'Completed', 'Warning', 'Failed', 'Skipped')
  ),
  summary TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  duration_ms INTEGER CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_workflow_step_logs_exec_created
  ON public.workflow_step_logs (workflow_execution_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_workflow_step_logs_org_created
  ON public.workflow_step_logs (organization_id, created_at DESC);

-- 4. Order validation reports (deterministic rules + Gemini summary per execution)
CREATE TABLE IF NOT EXISTS public.order_validation_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  workflow_execution_id UUID NOT NULL UNIQUE REFERENCES public.workflow_executions(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  extraction_id UUID NOT NULL REFERENCES public.document_extractions(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL DEFAULT 1 CHECK (extraction_version >= 1),
  overall_status TEXT NOT NULL CHECK (
    overall_status IN ('Validated', 'Needs Review', 'Rejected', 'Failed')
  ),
  critical_count INTEGER NOT NULL DEFAULT 0 CHECK (critical_count >= 0),
  warning_count INTEGER NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  info_count INTEGER NOT NULL DEFAULT 0 CHECK (info_count >= 0),
  report_data JSONB NOT NULL,
  ai_summary TEXT,
  ai_model_name TEXT,
  ai_analysis_status TEXT NOT NULL DEFAULT 'Skipped' CHECK (
    ai_analysis_status IN ('Completed', 'Fallback', 'Skipped', 'Failed')
  ),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_order_validation_reports_org_created
  ON public.order_validation_reports (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_validation_reports_doc_created
  ON public.order_validation_reports (document_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_order_validation_reports_updated_at ON public.order_validation_reports;
CREATE TRIGGER trg_order_validation_reports_updated_at
  BEFORE UPDATE ON public.order_validation_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 5. Cross-organization referential integrity guards
CREATE OR REPLACE FUNCTION public.enforce_workflow_execution_org_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_doc_org UUID;
  v_ext_org UUID;
  v_ext_doc UUID;
BEGIN
  SELECT organization_id INTO v_doc_org
  FROM public.documents
  WHERE id = NEW.document_id;

  SELECT organization_id, document_id INTO v_ext_org, v_ext_doc
  FROM public.document_extractions
  WHERE id = NEW.extraction_id;

  IF v_doc_org IS NULL OR v_ext_org IS NULL THEN
    RAISE EXCEPTION 'Referenced document or extraction does not exist.';
  END IF;

  IF v_doc_org <> NEW.organization_id OR v_ext_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Cross-organization workflow execution reference is prohibited.';
  END IF;

  IF v_ext_doc <> NEW.document_id THEN
    RAISE EXCEPTION 'Extraction does not belong to the referenced document.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workflow_executions_org_guard ON public.workflow_executions;
CREATE TRIGGER trg_workflow_executions_org_guard
  BEFORE INSERT OR UPDATE OF organization_id, document_id, extraction_id ON public.workflow_executions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_workflow_execution_org_consistency();

CREATE OR REPLACE FUNCTION public.enforce_workflow_child_org_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_exec_org UUID;
BEGIN
  SELECT organization_id INTO v_exec_org
  FROM public.workflow_executions
  WHERE id = NEW.workflow_execution_id;

  IF v_exec_org IS NULL OR v_exec_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Workflow child record must belong to the same organization as the workflow execution.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workflow_step_logs_org_guard ON public.workflow_step_logs;
CREATE TRIGGER trg_workflow_step_logs_org_guard
  BEFORE INSERT OR UPDATE OF organization_id, workflow_execution_id ON public.workflow_step_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_workflow_child_org_consistency();

DROP TRIGGER IF EXISTS trg_order_validation_reports_org_guard ON public.order_validation_reports;
CREATE TRIGGER trg_order_validation_reports_org_guard
  BEFORE INSERT OR UPDATE OF organization_id, workflow_execution_id ON public.order_validation_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_workflow_child_org_consistency();

-- 6. Row Level Security (RLS)
ALTER TABLE public.workflow_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflow_step_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_validation_reports ENABLE ROW LEVEL SECURITY;

-- workflow_definitions
DROP POLICY IF EXISTS workflow_definitions_select_org_member ON public.workflow_definitions;
CREATE POLICY workflow_definitions_select_org_member
  ON public.workflow_definitions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS workflow_definitions_insert_org_operator ON public.workflow_definitions;
CREATE POLICY workflow_definitions_insert_org_operator
  ON public.workflow_definitions
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS workflow_definitions_update_org_operator ON public.workflow_definitions;
CREATE POLICY workflow_definitions_update_org_operator
  ON public.workflow_definitions
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- workflow_executions
DROP POLICY IF EXISTS workflow_executions_select_org_member ON public.workflow_executions;
CREATE POLICY workflow_executions_select_org_member
  ON public.workflow_executions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS workflow_executions_insert_org_operator ON public.workflow_executions;
CREATE POLICY workflow_executions_insert_org_operator
  ON public.workflow_executions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (triggered_by IS NULL OR triggered_by = auth.uid())
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager'])
  );

DROP POLICY IF EXISTS workflow_executions_update_org_operator ON public.workflow_executions;
CREATE POLICY workflow_executions_update_org_operator
  ON public.workflow_executions
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- workflow_step_logs
DROP POLICY IF EXISTS workflow_step_logs_select_org_member ON public.workflow_step_logs;
CREATE POLICY workflow_step_logs_select_org_member
  ON public.workflow_step_logs
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS workflow_step_logs_insert_org_operator ON public.workflow_step_logs;
CREATE POLICY workflow_step_logs_insert_org_operator
  ON public.workflow_step_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- order_validation_reports
DROP POLICY IF EXISTS order_validation_reports_select_org_member ON public.order_validation_reports;
CREATE POLICY order_validation_reports_select_org_member
  ON public.order_validation_reports
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS order_validation_reports_insert_org_operator ON public.order_validation_reports;
CREATE POLICY order_validation_reports_insert_org_operator
  ON public.order_validation_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (created_by IS NULL OR created_by = auth.uid())
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager'])
  );

DROP POLICY IF EXISTS order_validation_reports_update_org_operator ON public.order_validation_reports;
CREATE POLICY order_validation_reports_update_org_operator
  ON public.order_validation_reports
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));
