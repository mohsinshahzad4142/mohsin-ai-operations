import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import type { AuthenticatedSession, IAuthService, ServiceCallResult } from '../types';
import { auditService } from './auditService';

export interface AuthActionResult<T = void> {
  ok: boolean;
  message: string;
  data?: T;
  requiresEmailConfirmation?: boolean;
}

function mapSupabaseAuthError(error: { message?: string } | null | undefined, fallback: string): string {
  const msg = error?.message?.trim() ?? '';
  if (!msg) return fallback;
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email address using the verification link sent to your inbox.';
  }
  if (lower.includes('user already registered')) {
    return 'An account with this email already exists. Sign in or reset your password instead.';
  }
  if (lower.includes('rate limit')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  return msg;
}

export class SupabaseAuthService implements IAuthService {
  readonly metadata = {
    serviceName: 'Workspace Authentication & RBAC',
    status: isSupabaseConfigured ? ('contract-ready' as const) : ('not-configured' as const),
    targetPhase: 'Part 2' as const,
    description:
      'Supabase Auth session verification, email/password sign-in, password recovery, and multi-tenant RBAC.',
  };

  async getSession(): Promise<Session | null> {
    const client = getSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    if (error) {
      return null;
    }
    return data.session;
  }

  async getCurrentSession(): Promise<ServiceCallResult<AuthenticatedSession | null>> {
    const session = await this.getSession();
    if (!isSupabaseConfigured) {
      return {
        implemented: true,
        status: 'not_implemented',
        message: 'Supabase environment variables are not configured.',
        data: null,
      };
    }

    if (!session?.user) {
      return {
        implemented: true,
        status: 'ok',
        message: 'No active authenticated session.',
        data: null,
      };
    }

    return {
      implemented: true,
      status: 'ok',
      message: 'Active Supabase session verified.',
      data: {
        userId: session.user.id,
        email: session.user.email ?? '',
        role: 'operator',
        organizationId: '',
      },
    };
  }

  async signUp(params: {
    fullName: string;
    email: string;
    password: string;
  }): Promise<AuthActionResult<{ userId: string }>> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        message: 'Supabase Auth is not configured. Add your Supabase URL and anon key first.',
      };
    }

    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/onboarding` : undefined;

    const { data, error } = await client.auth.signUp({
      email: params.email.trim(),
      password: params.password,
      options: {
        emailRedirectTo: redirectTo,
        data: {
          full_name: params.fullName.trim(),
        },
      },
    });

    if (error) {
      return {
        ok: false,
        message: mapSupabaseAuthError(error, 'Unable to create your account.'),
      };
    }

    const requiresConfirmation = Boolean(data.user && !data.session);
    return {
      ok: true,
      requiresEmailConfirmation: requiresConfirmation,
      message: requiresConfirmation
        ? 'Account created. Check your email inbox to confirm your address before signing in.'
        : 'Account created successfully. Continue to organization setup.',
      data: data.user ? { userId: data.user.id } : undefined,
    };
  }

  async signIn(params: {
    email: string;
    password: string;
  }): Promise<AuthActionResult<Session>> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        message: 'Supabase Auth is not configured. Add your Supabase URL and anon key first.',
      };
    }

    const { data, error } = await client.auth.signInWithPassword({
      email: params.email.trim(),
      password: params.password,
    });

    if (error || !data.session) {
      void auditService.reportAuthEvent({
        eventType: 'AUTH_LOGIN_FAILED',
        reason: error?.message?.toLowerCase().includes('rate') ? 'rate_limited' : 'invalid_credentials',
      });
      return {
        ok: false,
        message: mapSupabaseAuthError(error, 'Unable to sign in.'),
      };
    }

    void auditService.reportAuthEvent({
      eventType: 'AUTH_LOGIN_SUCCESS',
      accessToken: data.session.access_token,
    });

    return {
      ok: true,
      message: 'Signed in successfully.',
      data: data.session,
    };
  }

  async requestPasswordReset(email: string): Promise<AuthActionResult> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        message: 'Supabase Auth is not configured.',
      };
    }

    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}/reset-password` : undefined;

    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo,
    });

    if (error) {
      return {
        ok: false,
        message: mapSupabaseAuthError(error, 'Unable to send password reset email.'),
      };
    }

    void auditService.reportAuthEvent({
      eventType: 'AUTH_PASSWORD_RESET_REQUESTED',
    });

    return {
      ok: true,
      message:
        'If an account exists for that email, a password reset link has been sent.',
    };
  }

  async updatePassword(newPassword: string): Promise<AuthActionResult> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        ok: false,
        message: 'Supabase Auth is not configured.',
      };
    }

    const { error } = await client.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      return {
        ok: false,
        message: mapSupabaseAuthError(error, 'Unable to update password. Your reset link may have expired.'),
      };
    }

    const { data: sessionData } = await client.auth.getSession();
    void auditService.reportAuthEvent({
      eventType: 'AUTH_PASSWORD_UPDATED',
      accessToken: sessionData.session?.access_token,
    });

    return {
      ok: true,
      message: 'Your password has been updated.',
    };
  }

  async signOut(context?: { organizationId?: string | null }): Promise<ServiceCallResult<void>> {
    const client = getSupabaseClient();
    if (!client) {
      return {
        implemented: true,
        status: 'not_implemented',
        message: 'Supabase Auth is not configured.',
      };
    }

    const { data: currentSess } = await client.auth.getSession();
    if (currentSess.session?.access_token) {
      await auditService.reportAuthEvent({
        eventType: 'AUTH_LOGOUT',
        accessToken: currentSess.session.access_token,
        organizationId: context?.organizationId ?? null,
      });
    }

    const { error } = await client.auth.signOut();
    if (error) {
      return {
        implemented: true,
        status: 'ok',
        message: error.message,
      };
    }

    return {
      implemented: true,
      status: 'ok',
      message: 'Signed out cleanly.',
    };
  }
}

export const authService = new SupabaseAuthService();
