import { authorizedApiFetch } from './apiClient';
import type {
  WorkflowDefinitionRecord,
  WorkflowExecutionListItem,
  WorkflowValidationBundleResponse,
} from '../types';

export interface WorkflowExecutionsListResponse {
  items: WorkflowExecutionListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const validationService = {
  async listWorkflowDefinitions(params: {
    organizationId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<{ items: WorkflowDefinitionRecord[] }> {
    return authorizedApiFetch<{ items: WorkflowDefinitionRecord[] }>({
      path: `/api/organizations/${params.organizationId}/workflows/definitions`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async listWorkflowExecutions(params: {
    organizationId: string;
    accessToken: string;
    page?: number;
    pageSize?: number;
    status?: string;
    documentId?: string;
    signal?: AbortSignal;
  }): Promise<WorkflowExecutionsListResponse> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    if (params.status && params.status !== 'all') query.set('status', params.status);
    if (params.documentId) query.set('documentId', params.documentId);

    const qs = query.toString();
    return authorizedApiFetch<WorkflowExecutionsListResponse>({
      path: `/api/organizations/${params.organizationId}/workflows/executions${qs ? `?${qs}` : ''}`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async getWorkflowExecutionDetail(params: {
    organizationId: string;
    executionId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<WorkflowValidationBundleResponse> {
    return authorizedApiFetch<WorkflowValidationBundleResponse>({
      path: `/api/organizations/${params.organizationId}/workflows/executions/${params.executionId}`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async getDocumentValidation(params: {
    organizationId: string;
    documentId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<WorkflowValidationBundleResponse> {
    return authorizedApiFetch<WorkflowValidationBundleResponse>({
      path: `/api/organizations/${params.organizationId}/documents/${params.documentId}/validation`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async runDocumentValidation(params: {
    organizationId: string;
    documentId: string;
    accessToken: string;
    forceRerun?: boolean;
    signal?: AbortSignal;
  }): Promise<WorkflowValidationBundleResponse> {
    return authorizedApiFetch<WorkflowValidationBundleResponse>({
      path: `/api/organizations/${params.organizationId}/documents/${params.documentId}/validate`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        forceRerun: Boolean(params.forceRerun),
      },
      signal: params.signal,
    });
  },

  async retryWorkflowExecution(params: {
    organizationId: string;
    executionId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<WorkflowValidationBundleResponse> {
    return authorizedApiFetch<WorkflowValidationBundleResponse>({
      path: `/api/organizations/${params.organizationId}/workflows/executions/${params.executionId}/retry`,
      accessToken: params.accessToken,
      method: 'POST',
      signal: params.signal,
    });
  },
};
