import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { getDocumentProcessingConfig } from './config.ts';
import type {
  OcrExtractionInput,
  OcrProvider,
  PdfExtractedPage,
  PdfTextExtractionResult,
} from './types.ts';

export class PdfExtractionError extends Error {
  readonly code:
    | 'PDF_MALFORMED'
    | 'PDF_NO_EXTRACTABLE_TEXT'
    | 'PDF_EXTRACTION_TIMEOUT'
    | 'PDF_EXTRACTION_FAILED';
  readonly httpStatus: number;
  readonly pageCount: number | null;

  constructor(params: {
    code:
      | 'PDF_MALFORMED'
      | 'PDF_NO_EXTRACTABLE_TEXT'
      | 'PDF_EXTRACTION_TIMEOUT'
      | 'PDF_EXTRACTION_FAILED';
    message: string;
    httpStatus?: number;
    pageCount?: number | null;
  }) {
    super(params.message);
    this.name = 'PdfExtractionError';
    this.code = params.code;
    this.httpStatus = params.httpStatus ?? 422;
    this.pageCount = params.pageCount ?? null;
  }
}

export class DeferredOcrProvider implements OcrProvider {
  readonly isSupported = false;
  readonly providerName = 'ocr-deferred-part7';

  async extractText(_input: OcrExtractionInput): Promise<PdfTextExtractionResult> {
    throw new PdfExtractionError({
      code: 'PDF_NO_EXTRACTABLE_TEXT',
      message:
        'Scanned or image-only PDFs contain no extractable text, and OCR is not enabled in Part 6.',
      httpStatus: 422,
    });
  }
}

interface PositionedTextRun {
  str: string;
  x: number;
  y: number;
  hasEOL: boolean;
}

function reconstructPageReadingOrder(items: unknown[]): string {
  const runs: PositionedTextRun[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as {
      str?: unknown;
      transform?: unknown;
      hasEOL?: unknown;
    };
    if (typeof candidate.str !== 'string') continue;
    const text = candidate.str;
    if (!text && !candidate.hasEOL) continue;

    const transform = Array.isArray(candidate.transform) ? candidate.transform : [];
    const x = typeof transform[4] === 'number' ? transform[4] : 0;
    const y = typeof transform[5] === 'number' ? transform[5] : 0;

    runs.push({
      str: text,
      x,
      y,
      hasEOL: Boolean(candidate.hasEOL),
    });
  }

  if (runs.length === 0) return '';

  // Sort top-to-bottom (higher Y first within 2.5pt line tolerance), then left-to-right (lower X first)
  runs.sort((a, b) => {
    if (Math.abs(a.y - b.y) > 2.5) {
      return b.y - a.y;
    }
    return a.x - b.x;
  });

  const lines: string[] = [];
  let currentLineTokens: string[] = [];
  let currentLineY: number | null = null;

  for (const run of runs) {
    if (currentLineY !== null && Math.abs(run.y - currentLineY) > 2.5) {
      const joined = currentLineTokens.join(' ').replace(/\s+/g, ' ').trim();
      if (joined) lines.push(joined);
      currentLineTokens = [];
    }

    currentLineY = run.y;
    const cleanToken = run.str.trim();
    if (cleanToken) {
      currentLineTokens.push(cleanToken);
    }

    if (run.hasEOL) {
      const joined = currentLineTokens.join(' ').replace(/\s+/g, ' ').trim();
      if (joined) lines.push(joined);
      currentLineTokens = [];
      currentLineY = null;
    }
  }

  if (currentLineTokens.length > 0) {
    const joined = currentLineTokens.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) lines.push(joined);
  }

  return lines.join('\n').trim();
}

export interface ExtractPdfTextOptions {
  maxPages?: number;
  ocrProvider?: OcrProvider;
  timeoutMs?: number;
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer,
  fileName: string,
  options: ExtractPdfTextOptions = {}
): Promise<PdfTextExtractionResult> {
  const config = getDocumentProcessingConfig();
  const maxPages = options.maxPages ?? config.maxPdfPages;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const ocrProvider = options.ocrProvider ?? new DeferredOcrProvider();

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const extractionPromise = (async (): Promise<PdfTextExtractionResult> => {
    let pdfDoc: Awaited<typeof loadingTask.promise> | null = null;
    try {
      pdfDoc = await loadingTask.promise;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (/password/i.test(msg)) {
        throw new PdfExtractionError({
          code: 'PDF_MALFORMED',
          message:
            'This PDF is password-protected or encrypted and cannot be extracted automatically.',
          httpStatus: 422,
        });
      }
      throw new PdfExtractionError({
        code: 'PDF_MALFORMED',
        message: 'The uploaded PDF structure is malformed or corrupted and could not be parsed.',
        httpStatus: 422,
      });
    }

    const totalPages = pdfDoc.numPages;
    if (!Number.isInteger(totalPages) || totalPages <= 0) {
      throw new PdfExtractionError({
        code: 'PDF_MALFORMED',
        message: 'The uploaded PDF contains zero readable pages.',
        httpStatus: 422,
        pageCount: 0,
      });
    }

    const warnings: string[] = [];
    const pagesToRead = Math.min(totalPages, maxPages);
    if (totalPages > maxPages) {
      warnings.push(
        `PDF contains ${totalPages} pages; extraction was capped at the first ${maxPages} pages due to server resource limits.`
      );
    }

    const pages: PdfExtractedPage[] = [];
    for (let pageNumber = 1; pageNumber <= pagesToRead; pageNumber += 1) {
      if (timedOut) break;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const pageText = reconstructPageReadingOrder(textContent.items as unknown[]);
        pages.push({
          pageNumber,
          text: pageText,
          characterCount: pageText.length,
        });
      } catch {
        warnings.push(`Page ${pageNumber} encountered a parsing error and could not be extracted.`);
        pages.push({
          pageNumber,
          text: '',
          characterCount: 0,
        });
      }
    }

    try {
      await pdfDoc.cleanup();
    } catch {
      // Ignore cleanup errors after text collection
    }

    const combinedText = pages
      .map((page) => `--- Page ${page.pageNumber} of ${totalPages} ---\n${page.text || '[No extractable text on this page]'}`)
      .join('\n\n');

    const totalAlphanumericChars = pages.reduce((sum, p) => {
      const matches = p.text.match(/[a-zA-Z0-9]/g);
      return sum + (matches ? matches.length : 0);
    }, 0);

    if (totalAlphanumericChars < 10) {
      if (ocrProvider.isSupported) {
        return ocrProvider.extractText({
          buffer,
          fileName,
          pageCount: totalPages,
        });
      }
      throw new PdfExtractionError({
        code: 'PDF_NO_EXTRACTABLE_TEXT',
        message:
          'No extractable text was found in this PDF. It appears to be a scanned or image-only PDF, and OCR is not enabled in this phase.',
        httpStatus: 422,
        pageCount: totalPages,
      });
    }

    return {
      pageCount: totalPages,
      pages,
      combinedText,
      totalAlphanumericChars,
      ocrUsed: false,
      warnings,
    };
  })();

  try {
    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        void loadingTask.destroy().catch(() => {});
        reject(
          new PdfExtractionError({
            code: 'PDF_EXTRACTION_TIMEOUT',
            message: 'PDF text extraction exceeded the server time limit.',
            httpStatus: 504,
          })
        );
      }, timeoutMs);
    });

    return await Promise.race([extractionPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
    try {
      await loadingTask.destroy();
    } catch {
      // Already destroyed
    }
  }
}
