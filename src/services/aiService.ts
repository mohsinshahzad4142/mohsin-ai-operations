import { authorizedApiFetch } from './apiClient';
import type {
  AiAnalysisCategory,
  AiAssistantMessage,
  AiConfigurationStatus,
  AiProcessResponse,
} from '../types';

export const aiService = {
  async getStatus(params: {
    organizationId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<AiConfigurationStatus> {
    return authorizedApiFetch<AiConfigurationStatus>({
      path: `/api/organizations/${params.organizationId}/ai/status`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async chat(params: {
    organizationId: string;
    accessToken: string;
    prompt: string;
    category: AiAnalysisCategory;
    includeOrganizationContext: boolean;
    history: Array<Pick<AiAssistantMessage, 'role' | 'content'>>;
    signal?: AbortSignal;
  }): Promise<AiProcessResponse> {
    return authorizedApiFetch<AiProcessResponse>({
      path: `/api/organizations/${params.organizationId}/ai/chat`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        prompt: params.prompt,
        category: params.category,
        includeOrganizationContext: params.includeOrganizationContext,
        history: params.history.slice(-10),
      },
      signal: params.signal,
    });
  },

  async analyze(params: {
    organizationId: string;
    accessToken: string;
    prompt: string;
    category: AiAnalysisCategory;
    includeOrganizationContext: boolean;
    signal?: AbortSignal;
  }): Promise<AiProcessResponse> {
    return authorizedApiFetch<AiProcessResponse>({
      path: `/api/organizations/${params.organizationId}/ai/analyze`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        prompt: params.prompt,
        category: params.category,
        includeOrganizationContext: params.includeOrganizationContext,
      },
      signal: params.signal,
    });
  },

  async extractOrderIntent(params: {
    organizationId: string;
    accessToken: string;
    text: string;
    includeOrganizationContext: boolean;
    signal?: AbortSignal;
  }): Promise<AiProcessResponse> {
    return authorizedApiFetch<AiProcessResponse>({
      path: `/api/organizations/${params.organizationId}/ai/extract-order-intent`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        text: params.text,
        includeOrganizationContext: params.includeOrganizationContext,
      },
      signal: params.signal,
    });
  },

  async analyzeInventory(params: {
    organizationId: string;
    accessToken: string;
    prompt?: string;
    signal?: AbortSignal;
  }): Promise<AiProcessResponse> {
    return authorizedApiFetch<AiProcessResponse>({
      path: `/api/organizations/${params.organizationId}/ai/inventory-analysis`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        ...(params.prompt ? { prompt: params.prompt } : {}),
      },
      signal: params.signal,
    });
  },
};
