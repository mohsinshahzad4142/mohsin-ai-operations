import type {
  BusinessType,
  Organization,
  OrganizationInvitationFoundation,
  OrganizationMemberDetail,
  OrganizationMembership,
  OrganizationRole,
  UserProfile,
} from '../types';

export interface TenantContextResponse {
  user: {
    id: string;
    email: string;
  };
  profile: UserProfile | null;
  memberships: OrganizationMembership[];
}

export const BUSINESS_TYPES: BusinessType[] = [
  'Wholesaler',
  'Distributor',
  'Manufacturer',
  '3PL / Logistics',
  'Retail Chain',
  'Other B2B',
];

export const ROLE_DESCRIPTIONS: Record<OrganizationRole, string> = {
  Owner: 'Full workspace ownership, organization deletion, billing governance, and member role management.',
  Admin: 'Manage organization settings, team membership, and operational policies.',
  Manager: 'Oversee orders, workflows, inventory checks, and human approvals.',
  Member: 'Standard operational access to view and process assigned records.',
};

export function canManageOrganization(role: OrganizationRole | null | undefined): boolean {
  return role === 'Owner' || role === 'Admin';
}

async function authorizedFetch<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const message =
      typeof payload.message === 'string' && payload.message
        ? payload.message
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return payload as T;
}

export const organizationService = {
  async fetchTenantContext(accessToken: string): Promise<TenantContextResponse> {
    return authorizedFetch<TenantContextResponse>('/api/me', accessToken);
  },

  async updateMyProfile(
    accessToken: string,
    input: { fullName: string; avatarUrl: string }
  ): Promise<{ profile: UserProfile }> {
    return authorizedFetch<{ profile: UserProfile }>('/api/me/profile', accessToken, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  async createOrganization(
    accessToken: string,
    input: { name: string; businessType: BusinessType; website?: string }
  ): Promise<{ organization: Organization }> {
    return authorizedFetch<{ organization: Organization }>('/api/organizations', accessToken, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async updateOrganization(
    accessToken: string,
    organizationId: string,
    input: { name: string; businessType: BusinessType; website?: string }
  ): Promise<{ organization: Organization }> {
    return authorizedFetch<{ organization: Organization }>(
      `/api/organizations/${encodeURIComponent(organizationId)}`,
      accessToken,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      }
    );
  },

  async listOrganizationMembers(
    accessToken: string,
    organizationId: string
  ): Promise<{ members: OrganizationMemberDetail[]; callerRole: OrganizationRole }> {
    return authorizedFetch<{ members: OrganizationMemberDetail[]; callerRole: OrganizationRole }>(
      `/api/organizations/${encodeURIComponent(organizationId)}/members`,
      accessToken
    );
  },

  async listOrganizationInvitations(
    accessToken: string,
    organizationId: string
  ): Promise<{ invitations: OrganizationInvitationFoundation[] }> {
    return authorizedFetch<{ invitations: OrganizationInvitationFoundation[] }>(
      `/api/organizations/${encodeURIComponent(organizationId)}/invitations`,
      accessToken
    );
  },
};
