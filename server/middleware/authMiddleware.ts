import type { NextFunction, Request, Response } from 'express';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { getServerConfig } from '../config.ts';
import { createAnonSupabaseClient, createUserScopedSupabaseClient } from '../lib/supabaseServer.ts';

export type OrgRole = 'Owner' | 'Admin' | 'Manager' | 'Member';

export interface AuthenticatedRequestContext {
  user: User;
  accessToken: string;
  supabase: SupabaseClient;
}

export interface RequestWithAuth extends Request {
  authContext?: AuthenticatedRequestContext;
  orgRole?: OrgRole;
  correlationId?: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export async function requireAuth(
  req: RequestWithAuth,
  res: Response,
  next: NextFunction
): Promise<void> {
  const config = getServerConfig();
  if (!config.supabaseConfigured) {
    res.status(503).json({
      error: 'AUTH_NOT_CONFIGURED',
      message: 'Supabase authentication environment variables are not configured on the server.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Missing or malformed Authorization Bearer token.',
    });
    return;
  }

  const accessToken = authHeader.slice('Bearer '.length).trim();
  if (!accessToken) {
    res.status(401).json({
      error: 'UNAUTHORIZED',
      message: 'Empty access token.',
    });
    return;
  }

  const anonClient = createAnonSupabaseClient();
  const userClient = createUserScopedSupabaseClient(accessToken);
  if (!anonClient || !userClient) {
    res.status(503).json({
      error: 'AUTH_NOT_CONFIGURED',
      message: 'Supabase client unavailable.',
    });
    return;
  }

  const { data, error } = await anonClient.auth.getUser(accessToken);
  if (error || !data.user) {
    res.status(401).json({
      error: 'INVALID_OR_EXPIRED_SESSION',
      message: 'Session is invalid or expired. Please sign in again.',
    });
    return;
  }

  req.authContext = {
    user: data.user,
    accessToken,
    supabase: userClient,
  };
  next();
}

export function requireOrganizationRole(allowedRoles: OrgRole[]) {
  return async (req: RequestWithAuth, res: Response, next: NextFunction): Promise<void> => {
    const ctx = req.authContext;
    if (!ctx) {
      res.status(401).json({ error: 'UNAUTHORIZED', message: 'Authentication required.' });
      return;
    }

    const rawOrgId = req.params.organizationId;
    const organizationId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
    if (!organizationId || !isValidUuid(organizationId)) {
      res.status(400).json({ error: 'INVALID_ORGANIZATION_ID', message: 'Invalid organization ID.' });
      return;
    }

    const { data: membership, error } = await ctx.supabase
      .from('organization_members')
      .select('role')
      .eq('organization_id', organizationId)
      .eq('user_id', ctx.user.id)
      .maybeSingle();

    if (error) {
      res.status(500).json({
        error: 'MEMBERSHIP_VERIFICATION_FAILED',
        message: 'Unable to verify organization membership.',
      });
      return;
    }

    if (!membership) {
      res.status(403).json({
        error: 'FORBIDDEN_CROSS_TENANT',
        message: 'You do not have membership access to this organization.',
      });
      return;
    }

    const role = membership.role as OrgRole;
    if (!allowedRoles.includes(role)) {
      res.status(403).json({
        error: 'INSUFFICIENT_ROLE',
        message: `This action requires one of the following roles: ${allowedRoles.join(', ')}.`,
      });
      return;
    }

    req.orgRole = role;
    next();
  };
}
