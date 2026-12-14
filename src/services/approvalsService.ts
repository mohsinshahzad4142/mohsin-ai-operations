import type {
  ApprovalCommentRecord,
  ApprovalDetailResponse,
  ApprovalQueuePriority,
  ApprovalRequestRecord,
  ApprovalsListResponse,
  AutomationActionRecord,
  AutomationExecutionRecord,
  BackorderPolicy,
  EditApprovalProposalInput,
  EffectiveApprovalPermissions,
  ExecuteApprovalResponse,
  OrganizationApprovalPolicy,
  RevalidationOutcome,
} from '../types';
import { authorizedApiFetch } from './apiClient';

export const approvalsService = {
  async listApprovals(params: {
    organizationId: string;
    accessToken: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<ApprovalsListResponse> {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'All') query.set('status', params.status);
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();

    return authorizedApiFetch<ApprovalsListResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals${qs ? `?${qs}` : ''}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async submitForApproval(params: {
    organizationId: string;
    accessToken: string;
    documentId: string;
    priority?: ApprovalQueuePriority;
    assignedReviewerId?: string | null;
    note?: string | null;
  }): Promise<{ approval: ApprovalRequestRecord; alreadySubmitted: boolean }> {
    return authorizedApiFetch<{ approval: ApprovalRequestRecord; alreadySubmitted: boolean }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/submit`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        documentId: params.documentId,
        priority: params.priority,
        assignedReviewerId: params.assignedReviewerId ?? undefined,
        note: params.note ?? undefined,
      },
    });
  },

  async getApprovalDetail(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
    signal?: AbortSignal;
  }): Promise<ApprovalDetailResponse> {
    return authorizedApiFetch<ApprovalDetailResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async editProposal(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
    input: EditApprovalProposalInput;
  }): Promise<{
    approval: ApprovalRequestRecord;
    revalidation: RevalidationOutcome | null;
    reapprovalRequired: boolean;
  }> {
    return authorizedApiFetch<{
      approval: ApprovalRequestRecord;
      revalidation: RevalidationOutcome | null;
      reapprovalRequired: boolean;
    }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}`,
      accessToken: params.accessToken,
      method: 'PATCH',
      body: params.input,
    });
  },

  async decideApproval(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
    decision: 'Approve' | 'Reject' | 'Request Changes';
    reason?: string;
    confirmApproval?: boolean;
  }): Promise<{
    approval: ApprovalRequestRecord;
    revalidation: RevalidationOutcome | null;
  }> {
    return authorizedApiFetch<{
      approval: ApprovalRequestRecord;
      revalidation: RevalidationOutcome | null;
    }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}/decide`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        decision: params.decision,
        reason: params.reason ?? undefined,
        confirmApproval: params.confirmApproval === true,
      },
    });
  },

  async addComment(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
    body: string;
  }): Promise<{ comment: ApprovalCommentRecord }> {
    return authorizedApiFetch<{ comment: ApprovalCommentRecord }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}/comments`,
      accessToken: params.accessToken,
      method: 'POST',
      body: { body: params.body },
    });
  },

  async executeApprovedOrder(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
    confirmExecution: boolean;
  }): Promise<ExecuteApprovalResponse> {
    return authorizedApiFetch<ExecuteApprovalResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}/execute`,
      accessToken: params.accessToken,
      method: 'POST',
      body: { confirmExecution: params.confirmExecution },
    });
  },

  async attemptSendEmailDraft(params: {
    organizationId: string;
    accessToken: string;
    approvalId: string;
  }): Promise<{ sent: boolean }> {
    return authorizedApiFetch<{ sent: boolean }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/${encodeURIComponent(params.approvalId)}/email-draft/send`,
      accessToken: params.accessToken,
      method: 'POST',
    });
  },

  async getPolicy(params: {
    organizationId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<{
    policy: OrganizationApprovalPolicy;
    permissions: EffectiveApprovalPermissions;
  }> {
    return authorizedApiFetch<{
      policy: OrganizationApprovalPolicy;
      permissions: EffectiveApprovalPermissions;
    }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/policy`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async updatePolicy(params: {
    organizationId: string;
    accessToken: string;
    allowManagerApproval?: boolean;
    allowMemberApproval?: boolean;
    requireDualControlAboveAmount?: number | null;
    reserveStockOnExecution?: boolean;
    backorderPolicy?: BackorderPolicy;
  }): Promise<{
    policy: OrganizationApprovalPolicy;
    permissions: EffectiveApprovalPermissions;
  }> {
    return authorizedApiFetch<{
      policy: OrganizationApprovalPolicy;
      permissions: EffectiveApprovalPermissions;
    }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/approvals/policy`,
      accessToken: params.accessToken,
      method: 'PATCH',
      body: {
        allowManagerApproval: params.allowManagerApproval,
        allowMemberApproval: params.allowMemberApproval,
        requireDualControlAboveAmount: params.requireDualControlAboveAmount,
        reserveStockOnExecution: params.reserveStockOnExecution,
        backorderPolicy: params.backorderPolicy,
      },
    });
  },

  async listAutomationActions(params: {
    organizationId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<{ items: AutomationActionRecord[] }> {
    return authorizedApiFetch<{ items: AutomationActionRecord[] }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/automation/actions`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async listAutomationExecutions(params: {
    organizationId: string;
    accessToken: string;
    status?: string;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<{
    items: AutomationExecutionRecord[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const query = new URLSearchParams();
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();

    return authorizedApiFetch({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/automation/executions${qs ? `?${qs}` : ''}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async retryAutomationExecution(params: {
    organizationId: string;
    accessToken: string;
    executionId: string;
  }): Promise<ExecuteApprovalResponse> {
    return authorizedApiFetch<ExecuteApprovalResponse>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/automation/executions/${encodeURIComponent(params.executionId)}/retry`,
      accessToken: params.accessToken,
      method: 'POST',
    });
  },
};
