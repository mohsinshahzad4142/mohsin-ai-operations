-- Part 6 Migration 0007: Documents, Email Sources, Structured Document Extractions, Extraction Events & Private Storage

-- 1. Documents table (PDF uploads and ingested email/structured text sources)
CREATE TABLE IF NOT EXISTS public.documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  original_filename TEXT NOT NULL CHECK (char_length(trim(original_filename)) BETWEEN 1 AND 255),
  storage_bucket TEXT NOT NULL DEFAULT 'business-documents',
  storage_path TEXT,
  mime_type TEXT NOT NULL CHECK (char_length(trim(mime_type)) BETWEEN 1 AND 120),
  file_size BIGINT NOT NULL CHECK (file_size >= 0),
  file_sha256 TEXT,
  source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'email', 'structured_text')),
  processing_status TEXT NOT NULL DEFAULT 'Uploaded' CHECK (
    processing_status IN ('Uploaded', 'Pending', 'Processing', 'Extracted', 'Needs Review', 'Failed')
  ),
  failure_code TEXT,
  failure_message TEXT,
  page_count INTEGER CHECK (page_count IS NULL OR page_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_documents_org_storage_path UNIQUE (organization_id, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_documents_org_created
  ON public.documents (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_org_status
  ON public.documents (organization_id, processing_status);

CREATE INDEX IF NOT EXISTS idx_documents_org_sha256
  ON public.documents (organization_id, file_sha256)
  WHERE file_sha256 IS NOT NULL;

DROP TRIGGER IF EXISTS trg_documents_updated_at ON public.documents;
CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON public.documents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Email sources table (pasted / submitted inbound order email content)
CREATE TABLE IF NOT EXISTS public.email_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL UNIQUE REFERENCES public.documents(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject TEXT CHECK (subject IS NULL OR char_length(trim(subject)) BETWEEN 1 AND 300),
  sender_email TEXT CHECK (sender_email IS NULL OR char_length(trim(sender_email)) BETWEEN 3 AND 254),
  recipient_information TEXT,
  email_body TEXT NOT NULL CHECK (char_length(trim(email_body)) >= 1),
  received_at TIMESTAMPTZ,
  external_message_ref TEXT,
  processing_status TEXT NOT NULL DEFAULT 'Uploaded' CHECK (
    processing_status IN ('Uploaded', 'Pending', 'Processing', 'Extracted', 'Needs Review', 'Failed')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_email_sources_org_created
  ON public.email_sources (organization_id, created_at DESC);

-- 3. Structured document extractions table (one canonical extraction record per document, updated in-place on retry)
CREATE TABLE IF NOT EXISTS public.document_extractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL UNIQUE REFERENCES public.documents(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL DEFAULT 1 CHECK (extraction_version >= 1),
  extracted_data JSONB NOT NULL,
  source_text TEXT NOT NULL,
  warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  processing_status TEXT NOT NULL CHECK (
    processing_status IN ('Uploaded', 'Pending', 'Processing', 'Extracted', 'Needs Review', 'Failed')
  ),
  model_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_document_extractions_org_created
  ON public.document_extractions (organization_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_document_extractions_updated_at ON public.document_extractions;
CREATE TRIGGER trg_document_extractions_updated_at
  BEFORE UPDATE ON public.document_extractions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Extraction audit events table
CREATE TABLE IF NOT EXISTS public.extraction_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  extraction_id UUID REFERENCES public.document_extractions(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (char_length(trim(event_type)) BETWEEN 1 AND 80),
  event_details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_extraction_events_doc_created
  ON public.extraction_events (document_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_extraction_events_org_created
  ON public.extraction_events (organization_id, created_at DESC);

-- 5. Cross-organization integrity guard triggers
CREATE OR REPLACE FUNCTION public.enforce_document_org_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_doc_org UUID;
BEGIN
  SELECT organization_id INTO v_doc_org
  FROM public.documents
  WHERE id = NEW.document_id;

  IF v_doc_org IS NULL THEN
    RAISE EXCEPTION 'Referenced document does not exist.';
  END IF;

  IF v_doc_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Cross-organization document reference is prohibited.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_email_sources_org_guard ON public.email_sources;
CREATE TRIGGER trg_email_sources_org_guard
  BEFORE INSERT OR UPDATE ON public.email_sources
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_document_org_consistency();

DROP TRIGGER IF EXISTS trg_document_extractions_org_guard ON public.document_extractions;
CREATE TRIGGER trg_document_extractions_org_guard
  BEFORE INSERT OR UPDATE ON public.document_extractions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_document_org_consistency();

DROP TRIGGER IF EXISTS trg_extraction_events_org_guard ON public.extraction_events;
CREATE TRIGGER trg_extraction_events_org_guard
  BEFORE INSERT OR UPDATE ON public.extraction_events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_document_org_consistency();

-- 6. Row Level Security (RLS)
ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.extraction_events ENABLE ROW LEVEL SECURITY;

-- documents policies
DROP POLICY IF EXISTS documents_select_org_member ON public.documents;
CREATE POLICY documents_select_org_member
  ON public.documents
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS documents_insert_org_operator ON public.documents;
CREATE POLICY documents_insert_org_operator
  ON public.documents
  FOR INSERT
  TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager'])
  );

DROP POLICY IF EXISTS documents_update_org_operator ON public.documents;
CREATE POLICY documents_update_org_operator
  ON public.documents
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- email_sources policies
DROP POLICY IF EXISTS email_sources_select_org_member ON public.email_sources;
CREATE POLICY email_sources_select_org_member
  ON public.email_sources
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS email_sources_insert_org_operator ON public.email_sources;
CREATE POLICY email_sources_insert_org_operator
  ON public.email_sources
  FOR INSERT
  TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager'])
  );

DROP POLICY IF EXISTS email_sources_update_org_operator ON public.email_sources;
CREATE POLICY email_sources_update_org_operator
  ON public.email_sources
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- document_extractions policies
DROP POLICY IF EXISTS document_extractions_select_org_member ON public.document_extractions;
CREATE POLICY document_extractions_select_org_member
  ON public.document_extractions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS document_extractions_insert_org_operator ON public.document_extractions;
CREATE POLICY document_extractions_insert_org_operator
  ON public.document_extractions
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS document_extractions_update_org_operator ON public.document_extractions;
CREATE POLICY document_extractions_update_org_operator
  ON public.document_extractions
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- extraction_events policies
DROP POLICY IF EXISTS extraction_events_select_org_member ON public.extraction_events;
CREATE POLICY extraction_events_select_org_member
  ON public.extraction_events
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS extraction_events_insert_org_operator ON public.extraction_events;
CREATE POLICY extraction_events_insert_org_operator
  ON public.extraction_events
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (actor_user_id IS NULL OR actor_user_id = auth.uid())
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager'])
  );

-- 7. Private Supabase Storage bucket & org-isolated storage object policies
DO $$
BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('business-documents', 'business-documents', false, 10485760, ARRAY['application/pdf'])
  ON CONFLICT (id) DO UPDATE
    SET public = false,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

  DROP POLICY IF EXISTS business_documents_select_org_member ON storage.objects;
  CREATE POLICY business_documents_select_org_member
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
      bucket_id = 'business-documents'
      AND (storage.foldername(name))[1] = 'org'
      AND (storage.foldername(name))[2] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      AND public.is_org_member(((storage.foldername(name))[2])::uuid)
    );

  DROP POLICY IF EXISTS business_documents_insert_org_operator ON storage.objects;
  CREATE POLICY business_documents_insert_org_operator
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
      bucket_id = 'business-documents'
      AND (storage.foldername(name))[1] = 'org'
      AND (storage.foldername(name))[2] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      AND public.has_org_role(((storage.foldername(name))[2])::uuid, ARRAY['Owner', 'Admin', 'Manager'])
    );

  DROP POLICY IF EXISTS business_documents_update_org_operator ON storage.objects;
  CREATE POLICY business_documents_update_org_operator
    ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
      bucket_id = 'business-documents'
      AND (storage.foldername(name))[1] = 'org'
      AND (storage.foldername(name))[2] ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      AND public.has_org_role(((storage.foldername(name))[2])::uuid, ARRAY['Owner', 'Admin', 'Manager'])
    );
EXCEPTION
  WHEN insufficient_privilege OR undefined_table THEN
    RAISE NOTICE 'Storage bucket/policy DDL skipped due to insufficient privilege; configure private bucket "business-documents" via Supabase Dashboard Storage.';
END $$;
