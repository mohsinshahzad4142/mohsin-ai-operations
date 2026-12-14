-- Part 2 Migration 0003: Organization Invitations Foundation
-- Database and RLS foundation only; email delivery will be implemented in a later phase.

CREATE TABLE IF NOT EXISTS public.organization_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (position('@' in email) > 1),
  role TEXT NOT NULL CHECK (role IN ('Admin', 'Manager', 'Member')),
  invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc', now()) + interval '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_org_invitations_org_id
  ON public.organization_invitations (organization_id);

CREATE INDEX IF NOT EXISTS idx_org_invitations_email
  ON public.organization_invitations (lower(email));

CREATE UNIQUE INDEX IF NOT EXISTS uq_org_invitations_pending_email
  ON public.organization_invitations (organization_id, lower(email))
  WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_org_invitations_updated_at ON public.organization_invitations;
CREATE TRIGGER trg_org_invitations_updated_at
  BEFORE UPDATE ON public.organization_invitations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.organization_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_invitations_select_authorized ON public.organization_invitations;
CREATE POLICY org_invitations_select_authorized
  ON public.organization_invitations
  FOR SELECT
  TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
    OR lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS org_invitations_insert_owner_or_admin ON public.organization_invitations;
CREATE POLICY org_invitations_insert_owner_or_admin
  ON public.organization_invitations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
    AND invited_by = auth.uid()
  );

DROP POLICY IF EXISTS org_invitations_update_owner_or_admin ON public.organization_invitations;
CREATE POLICY org_invitations_update_owner_or_admin
  ON public.organization_invitations
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));

DROP POLICY IF EXISTS org_invitations_delete_owner_or_admin ON public.organization_invitations;
CREATE POLICY org_invitations_delete_owner_or_admin
  ON public.organization_invitations
  FOR DELETE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));
