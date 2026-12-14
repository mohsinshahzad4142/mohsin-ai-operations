-- Part 2 Migration 0002: Multi-Tenant Row Level Security (RLS) & Atomic Organization Onboarding

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_members ENABLE ROW LEVEL SECURITY;

-- Security-definer membership helpers (prevents recursive RLS evaluation)
CREATE OR REPLACE FUNCTION public.is_org_member(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_org_role(p_org_id UUID, p_allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.organization_members om
    WHERE om.organization_id = p_org_id
      AND om.user_id = auth.uid()
      AND om.role = ANY (p_allowed_roles)
  );
$$;

-- Atomic onboarding RPC: creates organization and assigns caller as Owner in one transaction
CREATE OR REPLACE FUNCTION public.create_organization_with_owner(
  p_name TEXT,
  p_business_type TEXT,
  p_website TEXT DEFAULT NULL
)
RETURNS public.organizations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_clean_name TEXT;
  v_clean_website TEXT;
  v_base_slug TEXT;
  v_slug TEXT;
  v_suffix INTEGER := 0;
  v_org public.organizations;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required to create an organization.';
  END IF;

  v_clean_name := trim(COALESCE(p_name, ''));
  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'Organization name must be between 2 and 120 characters.';
  END IF;

  v_clean_website := NULLIF(trim(COALESCE(p_website, '')), '');
  IF v_clean_website IS NOT NULL AND v_clean_website !~* '^https?://' THEN
    RAISE EXCEPTION 'Website URL must start with http:// or https://';
  END IF;

  -- Ensure profile exists in case user registered before trigger deployment
  INSERT INTO public.profiles (id, full_name, email)
  SELECT u.id, COALESCE(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)), u.email
  FROM auth.users u
  WHERE u.id = v_user_id
  ON CONFLICT (id) DO NOTHING;

  v_base_slug := regexp_replace(lower(v_clean_name), '[^a-z0-9]+', '-', 'g');
  v_base_slug := trim(BOTH '-' FROM v_base_slug);
  IF char_length(v_base_slug) = 0 THEN
    v_base_slug := 'organization';
  END IF;

  v_slug := v_base_slug;
  WHILE EXISTS (SELECT 1 FROM public.organizations WHERE slug = v_slug) LOOP
    v_suffix := v_suffix + 1;
    v_slug := v_base_slug || '-' || v_suffix::TEXT;
  END LOOP;

  INSERT INTO public.organizations (name, slug, business_type, website, created_by)
  VALUES (v_clean_name, v_slug, p_business_type, v_clean_website, v_user_id)
  RETURNING * INTO v_org;

  INSERT INTO public.organization_members (organization_id, user_id, role)
  VALUES (v_org.id, v_user_id, 'Owner');

  RETURN v_org;
END;
$$;

REVOKE ALL ON FUNCTION public.is_org_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_org_role(UUID, TEXT[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_organization_with_owner(TEXT, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_org_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_org_role(UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_organization_with_owner(TEXT, TEXT, TEXT) TO authenticated;

-- ==============================================================================
-- RLS POLICIES: profiles
-- ==============================================================================
DROP POLICY IF EXISTS profiles_select_self_or_org_teammates ON public.profiles;
CREATE POLICY profiles_select_self_or_org_teammates
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = id
    OR EXISTS (
      SELECT 1
      FROM public.organization_members my_org
      JOIN public.organization_members peer_org
        ON my_org.organization_id = peer_org.organization_id
      WHERE my_org.user_id = auth.uid()
        AND peer_org.user_id = profiles.id
    )
  );

DROP POLICY IF EXISTS profiles_insert_self ON public.profiles;
CREATE POLICY profiles_insert_self
  ON public.profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ==============================================================================
-- RLS POLICIES: organizations
-- ==============================================================================
DROP POLICY IF EXISTS organizations_select_members ON public.organizations;
CREATE POLICY organizations_select_members
  ON public.organizations
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(id));

-- Force organization creation through create_organization_with_owner RPC so Owner membership is atomic
DROP POLICY IF EXISTS organizations_insert_via_rpc_only ON public.organizations;
CREATE POLICY organizations_insert_via_rpc_only
  ON public.organizations
  FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS organizations_update_owner_or_admin ON public.organizations;
CREATE POLICY organizations_update_owner_or_admin
  ON public.organizations
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(id, ARRAY['Owner', 'Admin']))
  WITH CHECK (public.has_org_role(id, ARRAY['Owner', 'Admin']));

DROP POLICY IF EXISTS organizations_delete_owner_only ON public.organizations;
CREATE POLICY organizations_delete_owner_only
  ON public.organizations
  FOR DELETE
  TO authenticated
  USING (public.has_org_role(id, ARRAY['Owner']));

-- ==============================================================================
-- RLS POLICIES: organization_members
-- ==============================================================================
DROP POLICY IF EXISTS org_members_select_same_org ON public.organization_members;
CREATE POLICY org_members_select_same_org
  ON public.organization_members
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

-- Only Owners and Admins can add members; Admins cannot create Owners; users cannot self-insert
DROP POLICY IF EXISTS org_members_insert_owner_or_admin ON public.organization_members;
CREATE POLICY org_members_insert_owner_or_admin
  ON public.organization_members
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
    AND user_id <> auth.uid()
    AND (
      role <> 'Owner'
      OR public.has_org_role(organization_id, ARRAY['Owner'])
    )
  );

-- Only Owners and Admins can update roles of OTHER members (prevents self-privilege escalation)
DROP POLICY IF EXISTS org_members_update_owner_or_admin ON public.organization_members;
CREATE POLICY org_members_update_owner_or_admin
  ON public.organization_members
  FOR UPDATE
  TO authenticated
  USING (
    public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
    AND user_id <> auth.uid()
    AND (
      role <> 'Owner'
      OR public.has_org_role(organization_id, ARRAY['Owner'])
    )
  )
  WITH CHECK (
    public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
    AND user_id <> auth.uid()
    AND (
      role <> 'Owner'
      OR public.has_org_role(organization_id, ARRAY['Owner'])
    )
  );

-- Owners/Admins can remove non-Owner members (or Owners can remove any other member); non-Owners can leave
DROP POLICY IF EXISTS org_members_delete_authorized ON public.organization_members;
CREATE POLICY org_members_delete_authorized
  ON public.organization_members
  FOR DELETE
  TO authenticated
  USING (
    (
      user_id = auth.uid()
      AND role <> 'Owner'
    )
    OR (
      public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
      AND user_id <> auth.uid()
      AND (
        role <> 'Owner'
        OR public.has_org_role(organization_id, ARRAY['Owner'])
      )
    )
  );
