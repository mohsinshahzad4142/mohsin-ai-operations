import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { getDocumentProcessingConfig } from '../documents/config.ts';
import {
  defaultDocumentPipeline,
  DocumentPipelineError,
  DocumentProcessingPipeline,
} from '../documents/pipelineService.ts';
import { DocumentValidationError, sanitizePdfFilename } from '../documents/pdfValidator.ts';
import { defaultAuditService } from '../lib/auditService.ts';
import { getParam, isMissingRelationError, parsePagination, sanitizeSearchFilter } from '../lib/businessValidation.ts';
import { sanitizePublicErrorMessage } from '../lib/errorSanitizer.ts';
import {
  isValidUuid,
  requireAuth,
  requireOrganizationRole,
  type RequestWithAuth,
} from '../middleware/authMiddleware.ts';
import {
  createAiRateLimitMiddleware,
  SlidingWindowRateLimiter,
} from '../middleware/rateLimitMiddleware.ts';
import {
  assertOrganizationStoragePath,
  defaultDocumentStorageProvider,
  DocumentStorageError,
} from '../storage/documentStorageService.ts';

export interface DocumentsRouterDependencies {
  pipeline?: DocumentProcessingPipeline;
  rateLimiter?: SlidingWindowRateLimiter;
}

function createPdfUploadMiddleware() {
  const maxBytes = getDocumentProcessingConfig().maxPdfUploadBytes;
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
  });

  return (req: Request, res: Response, next: NextFunction): void => {
    upload.single('file')(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
          res.status(413).json({
            error: 'FILE_TOO_LARGE',
            message: `PDF exceeds the maximum upload size limit of ${maxMb} MB.`,
          });
          return;
        }
        res.status(400).json({
          error: 'UPLOAD_ERROR',
          message: err.message || 'Invalid multipart PDF upload.',
        });
        return;
      }

      res.status(400).json({
        error: 'UPLOAD_ERROR',
        message: 'Unable to parse uploaded file payload.',
      });
    });
  };
}

function sendDocumentError(res: Response, err: unknown): void {
  if (err instanceof DocumentPipelineError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
      ...(err.documentId ? { documentId: err.documentId } : {}),
    });
    return;
  }
  if (err instanceof DocumentValidationError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
    });
    return;
  }
  if (err instanceof DocumentStorageError) {
    res.status(err.httpStatus).json({
      error: err.code,
      message: err.message,
    });
    return;
  }

  res.status(500).json({
    error: 'DOCUMENT_PROCESSING_FAILED',
    message: 'An unexpected error occurred while processing this document.',
  });
}

export function createDocumentsRouter(deps: DocumentsRouterDependencies = {}): Router {
  const router = Router();
  const pipeline = deps.pipeline ?? defaultDocumentPipeline;
  const rateLimit = createAiRateLimitMiddleware(deps.rateLimiter);
  const uploadPdfMiddleware = createPdfUploadMiddleware();

  router.get(
    '/organizations/:organizationId/documents',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const { page, pageSize, from, to } = parsePagination(req.query as Record<string, unknown>);
      const search = sanitizeSearchFilter(req.query.search);
      const sourceFilter = typeof req.query.sourceType === 'string' ? req.query.sourceType : 'all';
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';

      let query = ctx.supabase
        .from('documents')
        .select('*', { count: 'exact' })
        .eq('organization_id', organizationId);

      if (sourceFilter !== 'all') {
        query = query.eq('source_type', sourceFilter);
      }
      if (statusFilter !== 'all') {
        query = query.eq('processing_status', statusFilter);
      }
      if (search) {
        query = query.ilike('original_filename', `%${search}%`);
      }

      const { data: docs, count, error } = await query
        .order('created_at', { ascending: false })
        .range(from, to);

      if (error) {
        if (isMissingRelationError(error)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message:
              'Document extraction tables have not been migrated in Supabase yet. Run migration 0007_documents_and_extractions.sql.',
          });
          return;
        }
        res.status(500).json({
          error: 'DOCUMENTS_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load documents.'),
        });
        return;
      }

      const docList = docs ?? [];
      const docIds = docList.map((d) => String(d.id));

      const [emailsRes, extractionsRes] =
        docIds.length > 0
          ? await Promise.all([
              ctx.supabase
                .from('email_sources')
                .select('document_id, subject, sender_email')
                .eq('organization_id', organizationId)
                .in('document_id', docIds),
              ctx.supabase
                .from('document_extractions')
                .select('document_id, extraction_version, processing_status, extracted_data')
                .eq('organization_id', organizationId)
                .in('document_id', docIds),
            ])
          : [{ data: [] }, { data: [] }];

      const emailByDocId = new Map<string, { subject: string | null; sender_email: string | null }>();
      for (const e of emailsRes.data ?? []) {
        emailByDocId.set(String(e.document_id), {
          subject: e.subject ? String(e.subject) : null,
          sender_email: e.sender_email ? String(e.sender_email) : null,
        });
      }

      const extractionByDocId = new Map<
        string,
        {
          extraction_version: number;
          processing_status: string;
          order_reference: string | null;
          customer_name: string | null;
          item_count: number;
        }
      >();
      for (const ext of extractionsRes.data ?? []) {
        const dataObj =
          ext.extracted_data && typeof ext.extracted_data === 'object'
            ? (ext.extracted_data as Record<string, unknown>)
            : {};
        const customerObj =
          dataObj.customer_information && typeof dataObj.customer_information === 'object'
            ? (dataObj.customer_information as Record<string, unknown>)
            : {};
        const itemsArr = Array.isArray(dataObj.items) ? dataObj.items : [];
        extractionByDocId.set(String(ext.document_id), {
          extraction_version: Number(ext.extraction_version ?? 1),
          processing_status: String(ext.processing_status),
          order_reference:
            typeof dataObj.order_reference === 'string' ? dataObj.order_reference : null,
          customer_name:
            typeof customerObj.company_name === 'string'
              ? customerObj.company_name
              : typeof customerObj.contact_name === 'string'
                ? customerObj.contact_name
                : null,
          item_count: itemsArr.length,
        });
      }

      const items = docList.map((doc) => {
        const docId = String(doc.id);
        const emailMeta = emailByDocId.get(docId);
        const extMeta = extractionByDocId.get(docId);
        return {
          ...doc,
          file_size: Number(doc.file_size ?? 0),
          email_subject: emailMeta?.subject ?? null,
          sender_email: emailMeta?.sender_email ?? null,
          extraction_version: extMeta?.extraction_version ?? null,
          extraction_status: extMeta?.processing_status ?? null,
          order_reference: extMeta?.order_reference ?? null,
          customer_name: extMeta?.customer_name ?? null,
          item_count: extMeta?.item_count ?? 0,
        };
      });

      const total = count ?? 0;
      const cfg = getDocumentProcessingConfig();
      res.json({
        items,
        total,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        limits: {
          maxPdfUploadBytes: cfg.maxPdfUploadBytes,
          maxPdfPages: cfg.maxPdfPages,
          emailBodyMaxChars: cfg.emailBodyMaxChars,
        },
      });
    }
  );

  router.get(
    '/organizations/:organizationId/documents/:documentId',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const documentId = getParam(req.params.documentId);
      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Invalid document ID.' });
        return;
      }

      const [{ data: doc, error: docError }, { data: emailSource }, { data: extraction }, { data: events }] =
        await Promise.all([
          ctx.supabase
            .from('documents')
            .select('*')
            .eq('id', documentId)
            .eq('organization_id', organizationId)
            .maybeSingle(),
          ctx.supabase
            .from('email_sources')
            .select('*')
            .eq('document_id', documentId)
            .eq('organization_id', organizationId)
            .maybeSingle(),
          ctx.supabase
            .from('document_extractions')
            .select('*')
            .eq('document_id', documentId)
            .eq('organization_id', organizationId)
            .maybeSingle(),
          ctx.supabase
            .from('extraction_events')
            .select('*')
            .eq('document_id', documentId)
            .eq('organization_id', organizationId)
            .order('created_at', { ascending: true }),
        ]);

      if (docError) {
        if (isMissingRelationError(docError)) {
          res.status(503).json({
            error: 'MIGRATIONS_PENDING',
            message:
              'Document extraction tables have not been migrated in Supabase yet. Run migration 0007_documents_and_extractions.sql.',
          });
          return;
        }
        res.status(500).json({
          error: 'DOCUMENT_FETCH_FAILED',
          message: sanitizePublicErrorMessage(docError, 'Unable to load document.'),
        });
        return;
      }

      if (!doc) {
        res.status(404).json({ error: 'DOCUMENT_NOT_FOUND', message: 'Document not found.' });
        return;
      }

      res.json({
        document: {
          ...doc,
          file_size: Number(doc.file_size ?? 0),
        },
        emailSource: emailSource ?? null,
        extraction: extraction ?? null,
        events: events ?? [],
        hasDownloadableFile: doc.source_type === 'pdf' && Boolean(doc.storage_path),
      });
    }
  );

  router.get(
    '/organizations/:organizationId/documents/:documentId/download',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager', 'Member']),
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const documentId = getParam(req.params.documentId);
      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Invalid document ID.' });
        return;
      }

      const { data: doc, error } = await ctx.supabase
        .from('documents')
        .select('id, source_type, original_filename, storage_bucket, storage_path')
        .eq('id', documentId)
        .eq('organization_id', organizationId)
        .maybeSingle();

      if (error) {
        res.status(500).json({
          error: 'DOCUMENT_FETCH_FAILED',
          message: sanitizePublicErrorMessage(error, 'Unable to load document file.'),
        });
        return;
      }
      if (!doc || doc.source_type !== 'pdf' || !doc.storage_path) {
        res.status(404).json({ error: 'DOCUMENT_FILE_NOT_FOUND', message: 'PDF file not found.' });
        return;
      }

      try {
        assertOrganizationStoragePath(String(doc.storage_path), organizationId);
        const fileBuffer = await defaultDocumentStorageProvider.downloadPdf({
          supabase: ctx.supabase,
          bucket: String(doc.storage_bucket),
          storagePath: String(doc.storage_path),
        });
        const safeName = sanitizePdfFilename(String(doc.original_filename));
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(fileBuffer);
      } catch (err) {
        sendDocumentError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/documents/upload-pdf',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    rateLimit,
    uploadPdfMiddleware,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);

      try {
        const result = await pipeline.ingestAndProcessPdf({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          file: req.file,
        });
        const doc = (result.document ?? {}) as Record<string, unknown>;
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'document',
          eventType: 'PDF_DOCUMENT_PROCESSED',
          entityType: 'document',
          entityId: typeof doc.id === 'string' ? doc.id : null,
          outcome: doc.processing_status === 'Failed' ? 'failure' : 'success',
          summary: `Uploaded and extracted PDF document "${String(doc.original_filename ?? 'document.pdf')}" (${String(doc.processing_status ?? 'Processed')}).`,
          metadata: { status: doc.processing_status, sourceType: 'pdf' },
          correlationId: req.correlationId ?? null,
        });
        res.status(201).json(result);
      } catch (err) {
        const code = err instanceof DocumentPipelineError ? err.code : 'PDF_PROCESSING_FAILED';
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'document',
          eventType: 'PDF_DOCUMENT_FAILED',
          entityType: 'document',
          entityId: err instanceof DocumentPipelineError ? err.documentId ?? null : null,
          outcome: 'failure',
          summary: `PDF document ingestion/extraction failed (${code}).`,
          metadata: { errorCode: code },
          correlationId: req.correlationId ?? null,
        });
        sendDocumentError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/documents/ingest-email',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    rateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);

      try {
        const result = await pipeline.ingestAndProcessEmail({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          body: (req.body ?? {}) as Record<string, unknown>,
        });
        const doc = (result.document ?? {}) as Record<string, unknown>;
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'document',
          eventType: 'EMAIL_ORDER_PROCESSED',
          entityType: 'document',
          entityId: typeof doc.id === 'string' ? doc.id : null,
          outcome: doc.processing_status === 'Failed' ? 'failure' : 'success',
          summary: `Ingested and extracted inbound email order (${String(doc.processing_status ?? 'Processed')}).`,
          metadata: { status: doc.processing_status, sourceType: 'email' },
          correlationId: req.correlationId ?? null,
        });
        res.status(201).json(result);
      } catch (err) {
        const code = err instanceof DocumentPipelineError ? err.code : 'EMAIL_PROCESSING_FAILED';
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'document',
          eventType: 'EMAIL_ORDER_FAILED',
          entityType: 'document',
          entityId: err instanceof DocumentPipelineError ? err.documentId ?? null : null,
          outcome: 'failure',
          summary: `Email order extraction failed (${code}).`,
          metadata: { errorCode: code },
          correlationId: req.correlationId ?? null,
        });
        sendDocumentError(res, err);
      }
    }
  );

  router.post(
    '/organizations/:organizationId/documents/:documentId/retry',
    requireAuth,
    requireOrganizationRole(['Owner', 'Admin', 'Manager']),
    rateLimit,
    async (req: RequestWithAuth, res) => {
      const ctx = req.authContext;
      if (!ctx) return;

      const organizationId = getParam(req.params.organizationId);
      const documentId = getParam(req.params.documentId);
      if (!isValidUuid(documentId)) {
        res.status(400).json({ error: 'INVALID_DOCUMENT_ID', message: 'Invalid document ID.' });
        return;
      }

      try {
        const result = await pipeline.retryDocumentExtraction({
          supabase: ctx.supabase,
          organizationId,
          userId: ctx.user.id,
          documentId,
        });
        const doc = (result.document ?? {}) as Record<string, unknown>;
        void defaultAuditService.recordEvent({
          supabase: ctx.supabase,
          organizationId,
          actorUserId: ctx.user.id,
          actorRole: req.orgRole ?? null,
          category: 'document',
          eventType: 'DOCUMENT_EXTRACTION_RETRIED',
          entityType: 'document',
          entityId: documentId,
          outcome: 'success',
          summary: `Retried document extraction for "${String(doc.original_filename ?? documentId)}" (${String(doc.processing_status ?? 'Completed')}).`,
          metadata: { status: doc.processing_status },
          correlationId: req.correlationId ?? null,
        });
        res.json(result);
      } catch (err) {
        sendDocumentError(res, err);
      }
    }
  );

  return router;
}
