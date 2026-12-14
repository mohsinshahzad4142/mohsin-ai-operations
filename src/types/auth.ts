export type OrganizationRole = 'Owner' | 'Admin' | 'Manager' | 'Member';

export type BusinessType =
  | 'Wholesaler'
  | 'Distributor'
  | 'Manufacturer'
  | '3PL / Logistics'
  | 'Retail Chain'
  | 'Other B2B';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  business_type: BusinessType;
  website: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationMembership {
  id: string;
  organization_id: string;
  role: OrganizationRole;
  created_at: string;
  organizations: Organization | null;
}

export interface OrganizationMemberDetail {
  id: string;
  organization_id: string;
  user_id: string;
  role: OrganizationRole;
  created_at: string;
  profiles: {
    id: string;
    full_name: string;
    email: string;
    avatar_url: string | null;
  } | null;
}

export interface OrganizationInvitationFoundation {
  id: string;
  organization_id: string;
  email: string;
  role: Exclude<OrganizationRole, 'Owner'>;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expires_at: string;
  created_at: string;
}
