import type { SupabaseClient } from '@supabase/supabase-js';

export type DocumentSourceType = 'pdf' | 'email' | 'structured_text';

export type DocumentProcessingStatus =
  | 'Uploaded'
  | 'Pending'
  | 'Processing'
  | 'Extracted'
  | 'Needs Review'
  | 'Failed';

export interface ExtractionFieldSource {
  field_name: string;
  original_value: string | null;
  normalized_value: string | null;
  source_snippet: string;
  page_number: number | null;
}

export interface ExtractedCustomerInformation {
  company_name: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  customer_reference: string | null;
  source_snippet: string | null;
  page_number: number | null;
}

export interface ExtractedDocumentLineItem {
  product_name: string | null;
  sku: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  discount: string | null;
  tax: string | null;
  line_total: number | null;
  source_text: string;
  page_number: number | null;
}

export interface DocumentExtraction {
  document_id: string;
  source_type: DocumentSourceType;
  verification_status: 'Unverified Extraction';
  customer_information: ExtractedCustomerInformation;
  order_reference: string | null;
  order_date: string | null;
  requested_delivery_date: string | null;
  currency: string | null;
  discount_summary: string | null;
  tax_summary: string | null;
  items: ExtractedDocumentLineItem[];
  delivery_address: string | null;
  delivery_instructions: string | null;
  additional_notes: string | null;
  field_sources: ExtractionFieldSource[];
  missing_fields: string[];
  warnings: string[];
  extraction_status: 'Extracted' | 'Needs Review';
}

export interface PdfExtractedPage {
  pageNumber: number;
  text: string;
  characterCount: number;
}

export interface PdfTextExtractionResult {
  pageCount: number;
  pages: PdfExtractedPage[];
  combinedText: string;
  totalAlphanumericChars: number;
  ocrUsed: boolean;
  warnings: string[];
}

export interface OcrExtractionInput {
  buffer: Buffer;
  fileName: string;
  pageCount: number;
}

export interface OcrProvider {
  readonly isSupported: boolean;
  readonly providerName: string;
  extractText(input: OcrExtractionInput): Promise<PdfTextExtractionResult>;
}

export interface DocumentStorageUploadResult {
  bucket: string;
  storagePath: string;
}

export interface DocumentStorageProvider {
  uploadPdf(params: {
    supabase: SupabaseClient;
    organizationId: string;
    documentId: string;
    sanitizedFilename: string;
    buffer: Buffer;
  }): Promise<DocumentStorageUploadResult>;
  downloadPdf(params: {
    supabase: SupabaseClient;
    bucket: string;
    storagePath: string;
  }): Promise<Buffer>;
  createShortLivedSignedUrl(params: {
    supabase: SupabaseClient;
    bucket: string;
    storagePath: string;
    expiresInSeconds?: number;
  }): Promise<string>;
}
