import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AiServiceError, classifyGeminiError } from '../ai/errorHandler.ts';
import { isMissingRelationError } from '../lib/businessValidation.ts';
import {
  assertOrganizationStoragePath,
  defaultDocumentStorageProvider,
  DocumentStorageError,
} from '../storage/documentStorageService.ts';
import {
  defaultDocumentAiExtractionService,
  DocumentAiExtractionService,
} from './aiExtractionService.ts';
import { getDocumentProcessingConfig } from './config.ts';
import { validateEmailSubmissionBody } from './emailValidation.ts';
import { extractTextFromPdfBuffer, PdfExtractionError } from './pdfExtractor.ts';
import { DocumentValidationError, validateUploadedPdf } from './pdfValidator.ts';
import type {
  DocumentExtraction,
  DocumentProcessingStatus,
  DocumentSourceType,
  DocumentStorageProvider,
  OcrProvider,
} from './types.ts';

export class DocumentPipelineError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly documentId?: string;

  constructor(code: string, message: string, httpStatus = 400, documentId?: string) {
    super(message);
    this.name = 'DocumentPipelineError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.documentId = documentId;
  }
}

class ConcurrencyGate {
  private activeCount = 0;

  async run<T>(maxConcurrent: number, fn: () => Promise<T>): Promise<T> {
    if (this.activeCount >= maxConcurrent) {
      throw new DocumentPipelineError(
        'PROCESSING_BUSY',
        'Document AI extraction capacity is currently busy with concurrent jobs. Please retry in a few seconds.',
        429
      );
    }

    this.activeCount += 1;
    try {
      return await fn();
    } finally {
      this.activeCount = Math.max(0, this.activeCount - 1);
    }
  }
}

export interface DocumentPipelineOptions {
  storageProvider?: DocumentStorageProvider;
  aiExtractor?: DocumentAiExtractionService;
  ocrProvider?: OcrProvider;
  extractPdfFn?: typeof extractTextFromPdfBuffer;
}

export class DocumentProcessingPipeline {
  private readonly storage: DocumentStorageProvider;
  private readonly aiExtractor: DocumentAiExtractionService;
  private readonly ocrProvider?: OcrProvider;
  private readonly extractPdfFn: typeof extractTextFromPdfBuffer;
  private readonly gate = new ConcurrencyGate();
  private readonly activeDocumentIds = new Set<string>();
  private readonly activeContentFingerprints = new Set<string>();

  constructor(options: DocumentPipelineOptions = {}) {
    this.storage = options.storageProvider ?? defaultDocumentStorageProvider;
    this.aiExtractor = options.aiExtractor ?? defaultDocumentAiExtractionService;
    this.ocrProvider = options.ocrProvider;
    this.extractPdfFn = options.extractPdfFn ?? extractTextFromPdfBuffer;
  }

  private async logEvent(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    extractionId?: string | null;
    actorUserId: string;
    eventType: string;
    eventDetails?: Record<string, unknown>;
  }): Promise<void> {
    const { error } = await params.supabase.from('extraction_events').insert({
      organization_id: params.organizationId,
      document_id: params.documentId,
      extraction_id: params.extractionId ?? null,
      actor_user_id: params.actorUserId,
      event_type: params.eventType,
      event_details: params.eventDetails ?? {},
    });

    if (error && !isMissingRelationError(error)) {
      console.warn('[document-pipeline] Failed to record extraction event:', error.code);
    }
  }

  private async markDocumentStatus(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    status: DocumentProcessingStatus;
    failureCode?: string | null;
    failureMessage?: string | null;
    pageCount?: number | null;
    sourceType?: DocumentSourceType;
  }): Promise<Record<string, unknown> | null> {
    const patch: Record<string, unknown> = {
      processing_status: params.status,
      failure_code: params.failureCode ?? null,
      failure_message: params.failureMessage ?? null,
    };
    if (params.pageCount !== undefined) {
      patch.page_count = params.pageCount;
    }

    const { data } = await params.supabase
      .from('documents')
      .update(patch)
      .eq('id', params.documentId)
      .eq('organization_id', params.organizationId)
      .select('*')
      .maybeSingle();

    if (params.sourceType === 'email') {
      await params.supabase
        .from('email_sources')
        .update({ processing_status: params.status })
        .eq('document_id', params.documentId)
        .eq('organization_id', params.organizationId);
    }

    return data ?? null;
  }

  private async upsertExtractionResult(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    extraction: DocumentExtraction;
    sourceText: string;
    modelName: string;
    nextVersion: number;
  }): Promise<Record<string, unknown>> {
    const { data, error } = await params.supabase
      .from('document_extractions')
      .upsert(
        {
          organization_id: params.organizationId,
          document_id: params.documentId,
          extraction_version: params.nextVersion,
          extracted_data: params.extraction,
          source_text: params.sourceText.slice(0, 100_000),
          warnings: params.extraction.warnings,
          processing_status: params.extraction.extraction_status,
          model_name: params.modelName,
        },
        { onConflict: 'document_id' }
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new DocumentPipelineError(
        'DATABASE_SAVE_FAILED',
        error?.message || 'Failed to save structured extraction output to the database.',
        500,
        params.documentId
      );
    }

    return data;
  }

  private mapErrorCodeAndMessage(err: unknown): {
    code: string;
    message: string;
    httpStatus: number;
  } {
    if (err instanceof DocumentPipelineError) {
      return { code: err.code, message: err.message, httpStatus: err.httpStatus };
    }
    if (err instanceof DocumentValidationError || err instanceof PdfExtractionError) {
      return { code: err.code, message: err.message, httpStatus: err.httpStatus };
    }
    if (err instanceof DocumentStorageError) {
      return { code: err.code, message: err.message, httpStatus: err.httpStatus };
    }
    if (err instanceof AiServiceError) {
      return { code: err.code, message: err.userMessage, httpStatus: err.httpStatus };
    }
    const classified = classifyGeminiError(err);
    return {
      code: classified.code,
      message: classified.userMessage,
      httpStatus: classified.httpStatus,
    };
  }

  async ingestAndProcessPdf(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    file?: {
      originalname?: string;
      mimetype?: string;
      size?: number;
      buffer?: Buffer;
    };
  }) {
    const config = getDocumentProcessingConfig();
    const validated = validateUploadedPdf({
      originalname: params.file?.originalname,
      mimetype: params.file?.mimetype,
      size: params.file?.size,
      buffer: params.file?.buffer,
      maxBytes: config.maxPdfUploadBytes,
    });

    const fingerprintKey = `${params.organizationId}:${validated.sha256}`;
    if (this.activeContentFingerprints.has(fingerprintKey)) {
      throw new DocumentPipelineError(
        'DUPLICATE_PROCESSING',
        'This PDF document is already being processed for your organization.',
        409
      );
    }

    // Check prior duplicate file SHA-256 in org
    const { data: existingDup, error: dupCheckError } = await params.supabase
      .from('documents')
      .select('id, processing_status')
      .eq('organization_id', params.organizationId)
      .eq('file_sha256', validated.sha256)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (dupCheckError) {
      if (isMissingRelationError(dupCheckError)) {
        throw new DocumentPipelineError(
          'MIGRATIONS_PENDING',
          'Document extraction tables have not been migrated in Supabase yet. Run migration 0007_documents_and_extractions.sql.',
          503
        );
      }
      throw new DocumentPipelineError(
        'DATABASE_ERROR',
        dupCheckError.message || 'Unable to verify document records.',
        500
      );
    }

    if (existingDup?.processing_status === 'Processing') {
      throw new DocumentPipelineError(
        'DUPLICATE_PROCESSING',
        'An identical PDF is currently processing. Wait for the active job to finish.',
        409,
        String(existingDup.id)
      );
    }

    const duplicateWarning = existingDup
      ? `A matching PDF (Document ${String(existingDup.id).slice(0, 8)}) was previously uploaded with status "${existingDup.processing_status}".`
      : undefined;

    const documentId = randomUUID();
    this.activeContentFingerprints.add(fingerprintKey);
    this.activeDocumentIds.add(documentId);

    try {
      const storageUpload = await this.storage.uploadPdf({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId,
        sanitizedFilename: validated.sanitizedFilename,
        buffer: validated.buffer,
      });

      const { data: insertedDoc, error: insertError } = await params.supabase
        .from('documents')
        .insert({
          id: documentId,
          organization_id: params.organizationId,
          uploaded_by: params.userId,
          original_filename: validated.originalFilename,
          storage_bucket: storageUpload.bucket,
          storage_path: storageUpload.storagePath,
          mime_type: validated.mimeType,
          file_size: validated.fileSize,
          file_sha256: validated.sha256,
          source_type: 'pdf',
          processing_status: 'Uploaded',
        })
        .select('*')
        .single();

      if (insertError || !insertedDoc) {
        throw new DocumentPipelineError(
          'DATABASE_SAVE_FAILED',
          insertError?.message || 'Unable to save document metadata.',
          500
        );
      }

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId,
        actorUserId: params.userId,
        eventType: 'DOCUMENT_UPLOADED',
        eventDetails: {
          filename: validated.originalFilename,
          fileSize: validated.fileSize,
          sha256: validated.sha256,
        },
      });

      return await this.runPdfExtractionPipeline({
        supabase: params.supabase,
        organizationId: params.organizationId,
        userId: params.userId,
        documentId,
        filename: validated.originalFilename,
        pdfBuffer: validated.buffer,
        nextVersion: 1,
        duplicateWarning,
      });
    } finally {
      this.activeContentFingerprints.delete(fingerprintKey);
      this.activeDocumentIds.delete(documentId);
    }
  }

  private async runPdfExtractionPipeline(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    documentId: string;
    filename: string;
    pdfBuffer: Buffer;
    nextVersion: number;
    duplicateWarning?: string;
  }) {
    const config = getDocumentProcessingConfig();

    await this.markDocumentStatus({
      supabase: params.supabase,
      organizationId: params.organizationId,
      documentId: params.documentId,
      status: 'Processing',
      sourceType: 'pdf',
    });

    await this.logEvent({
      supabase: params.supabase,
      organizationId: params.organizationId,
      documentId: params.documentId,
      actorUserId: params.userId,
      eventType: 'EXTRACTION_STARTED',
      eventDetails: { version: params.nextVersion, sourceType: 'pdf' },
    });

    try {
      const pdfResult = await this.extractPdfFn(params.pdfBuffer, params.filename, {
        maxPages: config.maxPdfPages,
        ocrProvider: this.ocrProvider,
      });

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        actorUserId: params.userId,
        eventType: 'TEXT_EXTRACTED',
        eventDetails: {
          pageCount: pdfResult.pageCount,
          alphanumericChars: pdfResult.totalAlphanumericChars,
          warnings: pdfResult.warnings,
        },
      });

      const aiOutcome = await this.gate.run(config.maxAiConcurrentJobs, () =>
        this.aiExtractor.extractOrderData({
          organizationId: params.organizationId,
          userId: params.userId,
          documentId: params.documentId,
          sourceType: 'pdf',
          documentName: params.filename,
          sourceText: pdfResult.combinedText,
          upstreamWarnings: pdfResult.warnings,
          supabase: params.supabase,
        })
      );

      const extractionRow = await this.upsertExtractionResult({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        extraction: aiOutcome.extraction,
        sourceText: pdfResult.combinedText,
        modelName: aiOutcome.modelName,
        nextVersion: params.nextVersion,
      });

      const updatedDoc = await this.markDocumentStatus({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        status: aiOutcome.extraction.extraction_status,
        pageCount: pdfResult.pageCount,
        sourceType: 'pdf',
      });

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        extractionId: String(extractionRow.id),
        actorUserId: params.userId,
        eventType: 'EXTRACTION_COMPLETED',
        eventDetails: {
          status: aiOutcome.extraction.extraction_status,
          version: params.nextVersion,
          itemCount: aiOutcome.extraction.items.length,
          modelName: aiOutcome.modelName,
        },
      });

      const { data: events } = await params.supabase
        .from('extraction_events')
        .select('*')
        .eq('document_id', params.documentId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: true });

      return {
        document: updatedDoc,
        emailSource: null,
        extraction: extractionRow,
        events: events ?? [],
        ...(params.duplicateWarning ? { duplicateWarning: params.duplicateWarning } : {}),
      };
    } catch (err) {
      const mapped = this.mapErrorCodeAndMessage(err);
      const pageCount = err instanceof PdfExtractionError ? err.pageCount : undefined;

      await this.markDocumentStatus({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        status: 'Failed',
        failureCode: mapped.code,
        failureMessage: mapped.message,
        pageCount,
        sourceType: 'pdf',
      });

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        actorUserId: params.userId,
        eventType: 'EXTRACTION_FAILED',
        eventDetails: {
          code: mapped.code,
          message: mapped.message,
          version: params.nextVersion,
        },
      });

      throw new DocumentPipelineError(mapped.code, mapped.message, mapped.httpStatus, params.documentId);
    }
  }

  async ingestAndProcessEmail(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    body: Record<string, unknown>;
  }) {
    const config = getDocumentProcessingConfig();
    const validation = validateEmailSubmissionBody(params.body, config.emailBodyMaxChars);
    if (validation.error || !validation.data) {
      throw new DocumentPipelineError(
        'EMAIL_VALIDATION_ERROR',
        validation.error ?? 'Invalid email payload.',
        400
      );
    }

    const emailData = validation.data;
    const documentId = randomUUID();
    const slug = (emailData.subject ?? 'pasted-order')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60);
    const syntheticFilename = `email_${slug || 'inbound'}.eml`;

    const { data: docRow, error: docInsertError } = await params.supabase
      .from('documents')
      .insert({
        id: documentId,
        organization_id: params.organizationId,
        uploaded_by: params.userId,
        original_filename: syntheticFilename,
        storage_bucket: config.storageBucket,
        storage_path: null,
        mime_type: 'text/plain',
        file_size: Buffer.byteLength(emailData.formattedSourceText, 'utf8'),
        file_sha256: null,
        source_type: 'email',
        processing_status: 'Uploaded',
      })
      .select('*')
      .single();

    if (docInsertError || !docRow) {
      if (isMissingRelationError(docInsertError)) {
        throw new DocumentPipelineError(
          'MIGRATIONS_PENDING',
          'Document extraction tables have not been migrated in Supabase yet. Run migration 0007_documents_and_extractions.sql.',
          503
        );
      }
      throw new DocumentPipelineError(
        'DATABASE_SAVE_FAILED',
        docInsertError?.message || 'Unable to store email document record.',
        500
      );
    }

    const { data: emailRow, error: emailInsertError } = await params.supabase
      .from('email_sources')
      .insert({
        organization_id: params.organizationId,
        document_id: documentId,
        submitted_by: params.userId,
        subject: emailData.subject,
        sender_email: emailData.senderEmail,
        recipient_information: emailData.recipientInformation,
        email_body: emailData.emailBody,
        received_at: emailData.receivedAt,
        external_message_ref: emailData.externalMessageRef,
        processing_status: 'Uploaded',
      })
      .select('*')
      .single();

    if (emailInsertError || !emailRow) {
      throw new DocumentPipelineError(
        'DATABASE_SAVE_FAILED',
        emailInsertError?.message || 'Unable to store email source record.',
        500,
        documentId
      );
    }

    await this.logEvent({
      supabase: params.supabase,
      organizationId: params.organizationId,
      documentId,
      actorUserId: params.userId,
      eventType: 'EMAIL_INGESTED',
      eventDetails: {
        subject: emailData.subject,
        senderEmail: emailData.senderEmail,
      },
    });

    this.activeDocumentIds.add(documentId);
    try {
      return await this.runEmailExtractionPipeline({
        supabase: params.supabase,
        organizationId: params.organizationId,
        userId: params.userId,
        documentId,
        subject: emailData.subject ?? 'Pasted Order Email',
        sourceText: emailData.formattedSourceText,
        emailRow,
        nextVersion: 1,
      });
    } finally {
      this.activeDocumentIds.delete(documentId);
    }
  }

  private async runEmailExtractionPipeline(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    documentId: string;
    subject: string;
    sourceText: string;
    emailRow: Record<string, unknown>;
    nextVersion: number;
  }) {
    const config = getDocumentProcessingConfig();

    await this.markDocumentStatus({
      supabase: params.supabase,
      organizationId: params.organizationId,
      documentId: params.documentId,
      status: 'Processing',
      sourceType: 'email',
    });

    await this.logEvent({
      supabase: params.supabase,
      organizationId: params.organizationId,
      documentId: params.documentId,
      actorUserId: params.userId,
      eventType: 'EXTRACTION_STARTED',
      eventDetails: { version: params.nextVersion, sourceType: 'email' },
    });

    try {
      const aiOutcome = await this.gate.run(config.maxAiConcurrentJobs, () =>
        this.aiExtractor.extractOrderData({
          organizationId: params.organizationId,
          userId: params.userId,
          documentId: params.documentId,
          sourceType: 'email',
          documentName: params.subject,
          sourceText: params.sourceText,
          supabase: params.supabase,
        })
      );

      const extractionRow = await this.upsertExtractionResult({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        extraction: aiOutcome.extraction,
        sourceText: params.sourceText,
        modelName: aiOutcome.modelName,
        nextVersion: params.nextVersion,
      });

      const updatedDoc = await this.markDocumentStatus({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        status: aiOutcome.extraction.extraction_status,
        sourceType: 'email',
      });

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        extractionId: String(extractionRow.id),
        actorUserId: params.userId,
        eventType: 'EXTRACTION_COMPLETED',
        eventDetails: {
          status: aiOutcome.extraction.extraction_status,
          version: params.nextVersion,
          itemCount: aiOutcome.extraction.items.length,
          modelName: aiOutcome.modelName,
        },
      });

      const { data: events } = await params.supabase
        .from('extraction_events')
        .select('*')
        .eq('document_id', params.documentId)
        .eq('organization_id', params.organizationId)
        .order('created_at', { ascending: true });

      return {
        document: updatedDoc,
        emailSource: params.emailRow,
        extraction: extractionRow,
        events: events ?? [],
      };
    } catch (err) {
      const mapped = this.mapErrorCodeAndMessage(err);
      await this.markDocumentStatus({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        status: 'Failed',
        failureCode: mapped.code,
        failureMessage: mapped.message,
        sourceType: 'email',
      });

      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        actorUserId: params.userId,
        eventType: 'EXTRACTION_FAILED',
        eventDetails: {
          code: mapped.code,
          message: mapped.message,
          version: params.nextVersion,
        },
      });

      throw new DocumentPipelineError(mapped.code, mapped.message, mapped.httpStatus, params.documentId);
    }
  }

  async retryDocumentExtraction(params: {
    supabase: SupabaseClient;
    organizationId: string;
    userId: string;
    documentId: string;
  }) {
    if (this.activeDocumentIds.has(params.documentId)) {
      throw new DocumentPipelineError(
        'DUPLICATE_PROCESSING',
        'Extraction is already running for this document.',
        409,
        params.documentId
      );
    }

    const { data: doc, error: docError } = await params.supabase
      .from('documents')
      .select('*')
      .eq('id', params.documentId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    if (docError) {
      if (isMissingRelationError(docError)) {
        throw new DocumentPipelineError(
          'MIGRATIONS_PENDING',
          'Document extraction tables have not been migrated in Supabase yet. Run migration 0007_documents_and_extractions.sql.',
          503
        );
      }
      throw new DocumentPipelineError('DATABASE_ERROR', docError.message, 500);
    }

    if (!doc) {
      throw new DocumentPipelineError('DOCUMENT_NOT_FOUND', 'Document not found.', 404);
    }

    if (doc.processing_status === 'Processing') {
      throw new DocumentPipelineError(
        'DUPLICATE_PROCESSING',
        'Document extraction is currently in progress. Duplicate retries are blocked.',
        409,
        params.documentId
      );
    }

    if (
      doc.failure_code === 'PDF_NO_EXTRACTABLE_TEXT' ||
      doc.failure_code === 'PDF_MALFORMED'
    ) {
      throw new DocumentPipelineError(
        String(doc.failure_code),
        String(
          doc.failure_message ||
            'This PDF could not yield extractable text and cannot be retried without a text-based PDF.'
        ),
        422,
        params.documentId
      );
    }

    const { data: existingExtraction } = await params.supabase
      .from('document_extractions')
      .select('extraction_version')
      .eq('document_id', params.documentId)
      .eq('organization_id', params.organizationId)
      .maybeSingle();

    const nextVersion = existingExtraction
      ? Number(existingExtraction.extraction_version ?? 1) + 1
      : 1;

    this.activeDocumentIds.add(params.documentId);
    try {
      await this.logEvent({
        supabase: params.supabase,
        organizationId: params.organizationId,
        documentId: params.documentId,
        actorUserId: params.userId,
        eventType: 'RETRY_REQUESTED',
        eventDetails: { nextVersion },
      });

      if (doc.source_type === 'email') {
        const { data: emailRow, error: emailError } = await params.supabase
          .from('email_sources')
          .select('*')
          .eq('document_id', params.documentId)
          .eq('organization_id', params.organizationId)
          .maybeSingle();

        if (emailError || !emailRow) {
          throw new DocumentPipelineError(
            'EMAIL_SOURCE_NOT_FOUND',
            'Email source content for this document was not found.',
            404,
            params.documentId
          );
        }

        const headerLines = [
          ...(emailRow.subject ? [`Subject: ${String(emailRow.subject)}`] : []),
          ...(emailRow.sender_email ? [`From: ${String(emailRow.sender_email)}`] : []),
          ...(emailRow.recipient_information
            ? [`To: ${String(emailRow.recipient_information)}`]
            : []),
          ...(emailRow.received_at ? [`Received-At: ${String(emailRow.received_at)}`] : []),
          ...(emailRow.external_message_ref
            ? [`Message-Ref: ${String(emailRow.external_message_ref)}`]
            : []),
        ];
        const formattedSourceText =
          headerLines.length > 0
            ? [...headerLines, '', String(emailRow.email_body)].join('\n')
            : String(emailRow.email_body);

        return await this.runEmailExtractionPipeline({
          supabase: params.supabase,
          organizationId: params.organizationId,
          userId: params.userId,
          documentId: params.documentId,
          subject: emailRow.subject ? String(emailRow.subject) : 'Pasted Order Email',
          sourceText: formattedSourceText,
          emailRow,
          nextVersion,
        });
      }

      if (!doc.storage_path || !doc.storage_bucket) {
        throw new DocumentPipelineError(
          'STORAGE_PATH_MISSING',
          'Stored PDF reference is missing for this document.',
          404,
          params.documentId
        );
      }

      assertOrganizationStoragePath(String(doc.storage_path), params.organizationId);
      const pdfBuffer = await this.storage.downloadPdf({
        supabase: params.supabase,
        bucket: String(doc.storage_bucket),
        storagePath: String(doc.storage_path),
      });

      return await this.runPdfExtractionPipeline({
        supabase: params.supabase,
        organizationId: params.organizationId,
        userId: params.userId,
        documentId: params.documentId,
        filename: String(doc.original_filename),
        pdfBuffer,
        nextVersion,
      });
    } finally {
      this.activeDocumentIds.delete(params.documentId);
    }
  }
}

export const defaultDocumentPipeline = new DocumentProcessingPipeline();
