import { createHash } from 'node:crypto';
import path from 'node:path';

const ALLOWED_PDF_MIME_TYPES = new Set([
  'application/pdf',
  'application/x-pdf',
]);

export class DocumentValidationError extends Error {
  readonly code: string;
  readonly httpStatus: number;

  constructor(code: string, message: string, httpStatus = 400) {
    super(message);
    this.name = 'DocumentValidationError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export interface ValidatedPdfUpload {
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: 'application/pdf';
  fileSize: number;
  sha256: string;
  buffer: Buffer;
}

export function sanitizePdfFilename(rawName: string): string {
  const baseName = path.basename(rawName || 'document.pdf');
  const cleaned = baseName
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+/, '')
    .slice(0, 120);

  if (!cleaned) return 'document.pdf';
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export function hasValidPdfSignature(buffer: Buffer): boolean {
  if (buffer.length < 8) return false;
  // Inspect first 1024 bytes for "%PDF-" magic header (PDF spec allows leading whitespace/BOM)
  const head = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  const headerIndex = head.indexOf('%PDF-');
  if (headerIndex === -1) return false;

  // Verify basic PDF object/trailer markers exist somewhere in file tail/body
  const tailWindowStart = Math.max(0, buffer.length - 4096);
  const tail = buffer.subarray(tailWindowStart).toString('latin1');
  const fullCheck = buffer.length <= 8192 ? buffer.toString('latin1') : tail;

  return fullCheck.includes('%%EOF') || fullCheck.includes('endobj') || fullCheck.includes('trailer');
}

export function validateUploadedPdf(params: {
  originalname?: string;
  mimetype?: string;
  size?: number;
  buffer?: Buffer;
  maxBytes: number;
}): ValidatedPdfUpload {
  if (!params.buffer || !Buffer.isBuffer(params.buffer)) {
    throw new DocumentValidationError(
      'MISSING_FILE',
      'No PDF file was uploaded. Attach a valid .pdf file in the "file" field.'
    );
  }

  const originalFilename = path.basename((params.originalname ?? '').trim() || 'upload.pdf').slice(0, 255);
  const lowerName = originalFilename.toLowerCase();
  if (!lowerName.endsWith('.pdf')) {
    throw new DocumentValidationError(
      'UNSUPPORTED_FILE_TYPE',
      'Only PDF files (.pdf) are supported in this phase.',
      415
    );
  }

  const declaredMime = (params.mimetype ?? '').trim().toLowerCase();
  if (declaredMime && !ALLOWED_PDF_MIME_TYPES.has(declaredMime)) {
    throw new DocumentValidationError(
      'UNSUPPORTED_MIME_TYPE',
      `Unsupported file MIME type "${declaredMime}". Only application/pdf documents are accepted.`,
      415
    );
  }

  const fileSize = params.buffer.length;
  if (fileSize === 0) {
    throw new DocumentValidationError(
      'EMPTY_DOCUMENT',
      'The uploaded PDF file is empty (0 bytes).'
    );
  }

  if (fileSize > params.maxBytes) {
    const maxMb = Math.round((params.maxBytes / (1024 * 1024)) * 10) / 10;
    throw new DocumentValidationError(
      'FILE_TOO_LARGE',
      `PDF exceeds the maximum allowed size of ${maxMb} MB.`,
      413
    );
  }

  if (!hasValidPdfSignature(params.buffer)) {
    throw new DocumentValidationError(
      'INVALID_PDF_SIGNATURE',
      'The uploaded file does not have a valid PDF binary signature and was rejected.'
    );
  }

  const sha256 = createHash('sha256').update(params.buffer).digest('hex');

  return {
    originalFilename,
    sanitizedFilename: sanitizePdfFilename(originalFilename),
    mimeType: 'application/pdf',
    fileSize,
    sha256,
    buffer: params.buffer,
  };
}
