-- Part 5 Migration 0006: AI Usage Tracking Foundation (Metadata Only — No Prompt Storage)

CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'google-gemini',
  model_name TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK (
    request_type IN (
      'chat',
      'general_assistance',
      'order_extraction',
      'product_identification',
      'customer_analysis',
      'inventory_analysis',
      'operation_summary'
    )
  ),
  input_tokens INTEGER CHECK (input_tokens IS NULL OR input_tokens >= 0),
  output_tokens INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0),
  token_count_source TEXT NOT NULL DEFAULT 'unavailable' CHECK (
    token_count_source IN ('provider_reported', 'unavailable')
  ),
  request_status TEXT NOT NULL CHECK (request_status IN ('success', 'error')),
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_org_created
  ON public.ai_usage_logs (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user_created
  ON public.ai_usage_logs (user_id, created_at DESC);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_usage_select_org_members ON public.ai_usage_logs;
CREATE POLICY ai_usage_select_org_members
  ON public.ai_usage_logs
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS ai_usage_insert_own_org_member ON public.ai_usage_logs;
CREATE POLICY ai_usage_insert_own_org_member
  ON public.ai_usage_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_org_member(organization_id)
  );
