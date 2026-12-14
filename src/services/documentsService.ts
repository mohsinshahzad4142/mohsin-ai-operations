import { authorizedApiFetch } from './apiClient';
import type {
  DocumentDetailResponse,
  DocumentListItem,
  DocumentProcessResponse,
} from '../types';

export interface DocumentListResponse {
  items: DocumentListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  limits: {
    maxPdfUploadBytes: number;
    maxPdfPages: number;
    emailBodyMaxChars: number;
  };
}

export const documentsService = {
  async listDocuments(params: {
    organizationId: string;
    accessToken: string;
    page?: number;
    pageSize?: number;
    search?: string;
    sourceType?: string;
    status?: string;
    signal?: AbortSignal;
  }): Promise<DocumentListResponse> {
    const query = new URLSearchParams();
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.sourceType && params.sourceType !== 'all') query.set('sourceType', params.sourceType);
    if (params.status && params.status !== 'all') query.set('status', params.status);

    const qs = query.toString();
    return authorizedApiFetch<DocumentListResponse>({
      path: `/api/organizations/${params.organizationId}/documents${qs ? `?${qs}` : ''}`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async getDocumentDetail(params: {
    organizationId: string;
    documentId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<DocumentDetailResponse> {
    return authorizedApiFetch<DocumentDetailResponse>({
      path: `/api/organizations/${params.organizationId}/documents/${params.documentId}`,
      accessToken: params.accessToken,
      method: 'GET',
      signal: params.signal,
    });
  },

  async uploadPdf(params: {
    organizationId: string;
    accessToken: string;
    file: File;
    signal?: AbortSignal;
  }): Promise<DocumentProcessResponse> {
    const formData = new FormData();
    formData.append('file', params.file);

    const response = await fetch(
      `/api/organizations/${params.organizationId}/documents/upload-pdf`,
      {
        method: 'POST',
        signal: params.signal,
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: formData,
      }
    );

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      const message =
        typeof payload.message === 'string' && payload.message
          ? payload.message
          : `PDF upload failed with status ${response.status}.`;
      throw new Error(message);
    }

    return payload as unknown as DocumentProcessResponse;
  },

  async ingestEmail(params: {
    organizationId: string;
    accessToken: string;
    subject?: string;
    senderEmail?: string;
    recipientInformation?: string;
    emailBody: string;
    receivedAt?: string;
    externalMessageRef?: string;
    signal?: AbortSignal;
  }): Promise<DocumentProcessResponse> {
    return authorizedApiFetch<DocumentProcessResponse>({
      path: `/api/organizations/${params.organizationId}/documents/ingest-email`,
      accessToken: params.accessToken,
      method: 'POST',
      body: {
        subject: params.subject?.trim() || undefined,
        senderEmail: params.senderEmail?.trim() || undefined,
        recipientInformation: params.recipientInformation?.trim() || undefined,
        emailBody: params.emailBody,
        receivedAt: params.receivedAt || undefined,
        externalMessageRef: params.externalMessageRef?.trim() || undefined,
      },
      signal: params.signal,
    });
  },

  async retryExtraction(params: {
    organizationId: string;
    documentId: string;
    accessToken: string;
    signal?: AbortSignal;
  }): Promise<DocumentProcessResponse> {
    return authorizedApiFetch<DocumentProcessResponse>({
      path: `/api/organizations/${params.organizationId}/documents/${params.documentId}/retry`,
      accessToken: params.accessToken,
      method: 'POST',
      signal: params.signal,
    });
  },

  async downloadPdfBlob(params: {
    organizationId: string;
    documentId: string;
    accessToken: string;
  }): Promise<Blob> {
    const response = await fetch(
      `/api/organizations/${params.organizationId}/documents/${params.documentId}/download`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      }
    );

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
      const message =
        typeof payload.message === 'string' && payload.message
          ? payload.message
          : `Download failed with status ${response.status}.`;
      throw new Error(message);
    }

    return response.blob();
  },
};
