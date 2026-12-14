import { Router } from 'express';
import { getServerConfig } from '../config.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';

const ALLOWED_BUSINESS_TYPES = new Set([
  'Wholesaler',
  'Distributor',
  'Manufacturer',
  '3PL / Logistics',
  'Retail Chain',
  'Other B2B',
]);

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function createOrganizationRouter(): Router {
  const router = Router();

  router.get('/auth/status', (_req, res) => {
    const config = getServerConfig();
    res.json({
      provider: 'supabase',
      configured: config.supabaseConfigured,
    });
  });

  router.get('/me', requireAuth, async (req: RequestWithAuth, res) => {
    const ctx = req.authContext;
    if (!ctx) return;

    const [{ data: profile, error: profileError }, { data: memberships, error: memError }] =
      await Promise.all([
        ctx.supabase
          .from('profiles')
          .select('id, full_name, email, avatar_url, created_at, updated_at')
          .eq('id', ctx.user.id)
          .maybeSingle(),
        ctx.supabase
          .from('organization_members')
          .select('id, organization_id, role, created_at, organizations(id, name, slug, business_type, website, created_at, updated_at)')
          .eq('user_id', ctx.user.id)
          .order('created_at', { ascending: true }),
      ]);

    if (profileError || memError) {
      res.status(500).json({
        error: 'TENANT_CONTEXT_ERROR',
        message: sanitizePublicErrorMessage(
          profileError ?? memError,
          'Failed to load account context.'
        ),
      });
      return;
    }

    res.json({
      user: {
        id: ctx.user.id,
        email: ctx.user.email ?? '',
      },
      profile,
      memberships: memberships ?? [],
    });
  });

  router.patch('/me/profile', requireAuth, async (req: RequestWithAuth, res) => {
    const ctx = req.authContext;
    if (!ctx) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const avatarRaw = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';

    if (fullName.length < 2 || fullName.length > 100) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Full name must be between 2 and 100 characters.',
      });
      return;
    }

    if (avatarRaw && !isSafeHttpUrl(avatarRaw)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Avatar URL must be a valid http:// or https:// URL.',
      });
      return;
    }

    const { data, error } = await ctx.supabase
      .from('profiles')
      .update({
        full_name: fullName,
        avatar_url: avatarRaw || null,
      })
      .eq('id', ctx.user.id)
      .select('id, full_name, email, avatar_url, created_at, updated_at')
      .single();

    if (error) {
      res.status(400).json({
        error: 'PROFILE_UPDATE_FAILED',
        message: sanitizePublicErrorMessage(error, 'Unable to update profile.'),
      });
      return;
    }

    void defaultAuditService.recordEvent({
      supabase: ctx.supabase,
      organizationId: null,
      actorUserId: ctx.user.id,
      actorRole: null,
      category: 'auth',
      eventType: 'PROFILE_UPDATED',
      entityType: 'profile',
      entityId: ctx.user.id,
      outcome: 'success',
      summary: 'Updated user account profile settings.',
      correlationId: req.correlationId ?? null,
    });

    res.json({ profile: data });
  });

  router.post('/organizations', requireAuth, async (req: RequestWithAuth, res) => {
    const ctx = req.authContext;
    if (!ctx) return;

    const body = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const businessType = typeof body.businessType === 'string' ? body.businessType.trim() : '';
    const websiteRaw = typeof body.website === 'string' ? body.website.trim() : '';

    if (name.length < 2 || name.length > 120) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Organization name must be between 2 and 120 characters.',
      });
      return;
    }

    if (!ALLOWED_BUSINESS_TYPES.has(businessType)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Please select a valid business type.',
      });
      return;
    }

    if (websiteRaw && !isSafeHttpUrl(websiteRaw)) {
      res.status(400).json({
        error: 'VALIDATION_ERROR',
        message: 'Website URL must start with http:// or https://.',
      });
      return;
    }

    const { data, error } = await ctx.supabase.rpc('create_organization_with_owner', {
      p_name: name,
      p_business_type: businessType,
      p_website: websiteRaw || null,
    });

    if (error) {
      res.status(400).json({
        error: 'ORG_CREATE_FAILED',
        message: sanitizePublicErrorMessage(error, 'Unable to create organization.'),
      });
      return;
    }

    const orgRecord = data as { id?: string; name?: string } | null;
    void defaultAuditService.recordEvent({
      supabase: ctx.supabase,
      organizationId: orgRecord?.id ?? null,
      actorUserId: ctx.user.id,
      actorRole: 'Owner',
      category: 'organization',
      eventType: 'ORGANIZATION_CREATED',
      entityType: 'organization',
      entityId: orgRecord?.id ?? null,
      outcome: 'success',
      summary: `Created organization "${orgRecord?.name ?? name}" (${businessType}).`,
      metadata: { businessType },
      correlationId: req.correlationId ?? null,
    });

    res.status(201).json({ organization: data });
  });

  router.patch(
    '/organizations/:organizationId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const rawOrgId = req.params.organizationId;
      const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
      const body = (req.body ?? {}) as Record<string, unknown>;
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const businessType = typeof body.businessType === 'string' ? body.businessType.trim() : '';
      const websiteRaw = typeof body.website === 'string' ? body.website.trim() : '';

      if (name.length < 2 || name.length > 120) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Organization name must be between 2 and 120 characters.',
        });
        return;
      }

      if (!ALLOWED_BUSINESS_TYPES.has(businessType)) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Please select a valid business type.',
        });
        return;
      }

      if (websiteRaw && !isSafeHttpUrl(websiteRaw)) {
        res.status(400).json({
          error: 'VALIDATION_ERROR',
          message: 'Website URL must start with http:// or https://.',
        });
        return;
      }

      const { data, error } = await ctx.supabase
        .from('organizations')
        .update({
          name,
          business_type: businessType,
          website: websiteRaw || null,
        })
        .eq('id', organizationId)
        .select('id, name, slug, business_type, website, created_at, updated_at')
        .single();

      if (error) {
        res.status(400).json({
          error: 'ORG_UPDATE_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to update organization settings.'),
        });
        return;
      }

      void defaultAuditService.recordEvent({
        supabase: ctx.supabase,
        organizationId,
        actorUserId: ctx.user.id,
        actorRole: req.orgRole ?? null,
        category: 'organization',
        eventType: 'ORGANIZATION_UPDATED',
        entityType: 'organization',
        entityId: organizationId,
        outcome: 'success',
        summary: `Updated organization settings for "${name}" (${businessType}).`,
        metadata: { businessType },
        correlationId: req.correlationId ?? null,
      });

      res.json({ organization: data });
    }
  );

  router.get(
    '/organizations/:organizationId/members',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const rawOrgId = req.params.organizationId;
      const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
      const { data, error } = await ctx.supabase
        .from('organization_members')
        .select('id, organization_id, user_id, role, created_at, profiles(id, full_name, email, avatar_url)')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: true });

      if (error) {
        res.status(500).json({
          error: 'MEMBERS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load organization members.'),
        });
        return;
      }

      res.json({ members: data ?? [], callerRole: req.orgRole });
    }
  );

  router.get(
    '/organizations/:organizationId/invitations',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const rawOrgId = req.params.organizationId;
      const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
      const { data, error } = await ctx.supabase
        .from('organization_invitations')
        .select('id, organization_id, email, role, status, expires_at, created_at')
        .eq('organization_id', organizationId)
        .order('created_at', { ascending: false });

      if (error) {
        res.status(500).json({
          error: 'INVITATIONS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load organization invitations.'),
        });
        return;
      }

      res.json({ invitations: data ?? [] });
    }
  );

  return router;
}
