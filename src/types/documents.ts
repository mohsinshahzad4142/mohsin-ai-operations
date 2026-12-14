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

export interface DocumentRecord {
  id: string;
  organization_id: string;
  uploaded_by: string;
  original_filename: string;
  storage_bucket: string;
  storage_path: string | null;
  mime_type: string;
  file_size: number;
  file_sha256: string | null;
  source_type: DocumentSourceType;
  processing_status: DocumentProcessingStatus;
  failure_code: string | null;
  failure_message: string | null;
  page_count: number | null;
  created_at: string;
  updated_at: string;
}

export interface EmailSourceRecord {
  id: string;
  organization_id: string;
  document_id: string;
  submitted_by: string;
  subject: string | null;
  sender_email: string | null;
  recipient_information: string | null;
  email_body: string;
  received_at: string | null;
  external_message_ref: string | null;
  processing_status: DocumentProcessingStatus;
  created_at: string;
}

export interface DocumentExtractionRecord {
  id: string;
  organization_id: string;
  document_id: string;
  extraction_version: number;
  extracted_data: DocumentExtraction;
  source_text: string;
  warnings: string[];
  processing_status: DocumentProcessingStatus;
  model_name: string;
  created_at: string;
  updated_at: string;
}

export interface ExtractionEventRecord {
  id: string;
  organization_id: string;
  document_id: string;
  extraction_id: string | null;
  actor_user_id: string | null;
  event_type: string;
  event_details: Record<string, unknown>;
  created_at: string;
}

export interface DocumentListItem extends DocumentRecord {
  email_subject: string | null;
  sender_email: string | null;
  extraction_version: number | null;
  extraction_status: DocumentProcessingStatus | null;
  order_reference: string | null;
  customer_name: string | null;
  item_count: number;
}

export interface DocumentDetailResponse {
  document: DocumentRecord;
  emailSource: EmailSourceRecord | null;
  extraction: DocumentExtractionRecord | null;
  events: ExtractionEventRecord[];
  hasDownloadableFile: boolean;
}

export interface DocumentProcessResponse {
  document: DocumentRecord;
  emailSource: EmailSourceRecord | null;
  extraction: DocumentExtractionRecord | null;
  events: ExtractionEventRecord[];
  duplicateWarning?: string;
}
