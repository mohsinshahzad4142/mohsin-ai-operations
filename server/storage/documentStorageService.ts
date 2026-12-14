import type { SupabaseClient } from '@supabase/supabase-js';
import { getDocumentProcessingConfig } from '../documents/config.ts';
import type {
  DocumentStorageProvider,
  DocumentStorageUploadResult,
} from '../documents/types.ts';

export class DocumentStorageError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 502) {
    super(message);
    this.name = 'DocumentStorageError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function buildOrganizationDocumentStoragePath(params: {
  organizationId: string;
  documentId: string;
  sanitizedFilename: string;
}): string {
  return `org/${params.organizationId}/documents/${params.documentId}/${params.sanitizedFilename}`;
}

export function assertOrganizationStoragePath(
  storagePath: string,
  organizationId: string
): void {
  const expectedPrefix = `org/${organizationId}/documents/`;
  if (!storagePath.startsWith(expectedPrefix) || storagePath.includes('..')) {
    throw new DocumentStorageError(
      'INVALID_STORAGE_PATH',
      'Storage path does not belong to the authorized organization.',
      403
    );
  }
}

export class SupabasePrivateDocumentStorage implements DocumentStorageProvider {
  async uploadPdf(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    sanitizedFilename: string;
    buffer: Buffer;
  }): Promise<DocumentStorageUploadResult> {
    const bucket = getDocumentProcessingConfig().storageBucket;
    const storagePath = buildOrganizationDocumentStoragePath({
      organizationId: params.organizationId,
      documentId: params.documentId,
      sanitizedFilename: params.sanitizedFilename,
    });

    const { error } = await params.supabase.storage
      .from(bucket)
      .upload(storagePath, params.buffer, {
        contentType: 'application/pdf',
        upsert: false,
      });

    if (error) {
      const msg = error.message || 'Unable to store PDF in private organization storage.';
      const isMissingBucket = /bucket not found|does not exist/i.test(msg);
      throw new DocumentStorageError(
        isMissingBucket ? 'STORAGE_BUCKET_NOT_FOUND' : 'STORAGE_UPLOAD_FAILED',
        isMissingBucket
          ? `Private storage bucket "${bucket}" is not configured in Supabase. Run migration 0007 or create a private bucket named "${bucket}".`
          : `Private document upload failed: ${msg}`,
        isMissingBucket ? 503 : 502
      );
    }

    return {
      bucket,
      storagePath,
    };
  }

  async downloadPdf(params: {
    supabase: SupabaseClient;
    bucket: string;
    storagePath: string;
  }): Promise<Buffer> {
    const { data, error } = await params.supabase.storage
      .from(params.bucket)
      .download(params.storagePath);

    if (error || !data) {
      throw new DocumentStorageError(
        'STORAGE_DOWNLOAD_FAILED',
        error?.message || 'Unable to retrieve document bytes from private storage.',
        502
      );
    }

    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async createShortLivedSignedUrl(params: {
    supabase: SupabaseClient;
    bucket: string;
    storagePath: string;
    expiresInSeconds?: number;
  }): Promise<string> {
    const ttl = Math.min(300, Math.max(30, params.expiresInSeconds ?? 60));
    const { data, error } = await params.supabase.storage
      .from(params.bucket)
      .createSignedUrl(params.storagePath, ttl);

    if (error || !data?.signedUrl) {
      throw new DocumentStorageError(
        'STORAGE_SIGNED_URL_FAILED',
        error?.message || 'Unable to generate temporary authorized download link.',
        502
      );
    }

    return data.signedUrl;
  }
}

export const defaultDocumentStorageProvider = new SupabasePrivateDocumentStorage();
