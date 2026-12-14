export type WorkflowStage =
  | 'Received'
  | 'Extraction Ready'
  | 'Validating'
  | 'Validated'
  | 'Needs Review'
  | 'Rejected'
  | 'Failed';

export type ValidationOverallStatus = 'Validated' | 'Needs Review' | 'Rejected' | 'Failed';

export type ValidationIssueCategory =
  | 'Customer'
  | 'Product & SKU'
  | 'Quantity'
  | 'Price & Currency'
  | 'Inventory'
  | 'Order Completeness';

export type ValidationIssueSeverity = 'Critical' | 'Warning' | 'Informational';

export type WorkflowStepStatus = 'Started' | 'Completed' | 'Warning' | 'Failed' | 'Skipped';

export type AiValidationAnalysisStatus = 'Completed' | 'Fallback' | 'Skipped' | 'Failed';

export interface DbCustomerRecord {
  id: string;
  organization_id: string;
  customer_code: string;
  company_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  is_archived: boolean;
}

export interface DbProductRecord {
  id: string;
  organization_id: string;
  sku: string;
  name: string;
  unit: string;
  selling_price: number;
  purchase_price: number;
  currency: string;
  stock_quantity: number;
  reserved_quantity: number;
  minimum_stock_level: number;
  is_active: boolean;
}

export interface ValidationIssue {
  id: string;
  category: ValidationIssueCategory;
  severity: ValidationIssueSeverity;
  code: string;
  description: string;
  affected_field: string;
  item_index: number | null;
  extracted_value: string | null;
  verified_database_value: string | null;
  source_evidence: string | null;
  catalog_or_inventory_evidence: string | null;
  suggested_action: string;
  requires_human_review: boolean;
  authority: 'Deterministic Rule';
}

export interface CustomerMatchCandidate {
  id: string;
  customer_code: string;
  company_name: string;
  contact_name: string | null;
  email: string | null;
  is_archived: boolean;
  match_reason: string;
}

export interface CustomerValidationResult {
  status: 'Exact Match' | 'Archived Match' | 'Ambiguous Match' | 'Not Found' | 'Missing';
  match_basis:
    | 'customer_code'
    | 'email'
    | 'company_name_exact'
    | 'multiple_candidates'
    | 'none';
  extracted_company_name: string | null;
  extracted_contact_name: string | null;
  extracted_email: string | null;
  extracted_customer_reference: string | null;
  source_snippet: string | null;
  matched_customer: CustomerMatchCandidate | null;
  candidate_matches: CustomerMatchCandidate[];
  requires_human_review: boolean;
}

export interface ProductMatchCandidate {
  id: string;
  sku: string;
  name: string;
  unit: string;
  selling_price: number;
  currency: string;
  stock_quantity: number;
  reserved_quantity: number;
  available_quantity: number;
  is_active: boolean;
  match_reason: string;
}

export interface ProductLineValidationResult {
  item_index: number;
  extracted_product_name: string | null;
  extracted_sku: string | null;
  source_text: string;
  page_number: number | null;
  status:
    | 'Exact SKU Match'
    | 'Exact Name Match'
    | 'Inactive Product'
    | 'Ambiguous Match'
    | 'Unknown SKU'
    | 'Missing Reference';
  matched_product: ProductMatchCandidate | null;
  suggested_matches: ProductMatchCandidate[];
  requires_human_review: boolean;
}

export interface ProductValidationSummary {
  status: 'All Matched' | 'Partial / Needs Review' | 'Unmatched';
  total_lines: number;
  matched_count: number;
  unmatched_or_flagged_count: number;
  lines: ProductLineValidationResult[];
}

export interface QuantityLineValidationResult {
  item_index: number;
  extracted_quantity: number | null;
  extracted_unit: string | null;
  status: 'Valid' | 'Bulk Review' | 'Duplicate Line' | 'Invalid' | 'Missing';
  notes: string[];
  requires_human_review: boolean;
}

export interface QuantityValidationResult {
  status: 'Valid' | 'Needs Review' | 'Invalid';
  total_requested_units: number;
  duplicate_skus: string[];
  lines: QuantityLineValidationResult[];
}

export interface PriceLineValidationResult {
  item_index: number;
  extracted_unit_price: number | null;
  extracted_line_total: number | null;
  extracted_currency: string | null;
  catalog_unit_price: number | null;
  catalog_currency: string | null;
  price_difference: number | null;
  price_difference_percent: number | null;
  status:
    | 'Aligned'
    | 'Price Mismatch'
    | 'Currency Mismatch'
    | 'Missing Extracted Price'
    | 'Unchecked (Unmatched Product)';
  notes: string[];
  requires_human_review: boolean;
}

export interface PriceCurrencyValidationResult {
  status: 'Aligned' | 'Needs Review' | 'Currency Mismatch';
  extracted_currency: string | null;
  catalog_currencies: string[];
  lines: PriceLineValidationResult[];
}

export interface InventoryLineValidationResult {
  item_index: number;
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  requested_quantity: number | null;
  cumulative_requested_for_product: number | null;
  stock_quantity: number | null;
  reserved_quantity: number | null;
  available_quantity: number | null;
  minimum_stock_level: number | null;
  availability_status:
    | 'Sufficient'
    | 'Low Stock'
    | 'Insufficient Stock'
    | 'Unchecked (Unmatched Product)';
  reservation_performed: false;
  note: string;
}

export interface InventoryValidationResult {
  status: 'Sufficient' | 'Low Stock Warning' | 'Insufficient Stock' | 'Unchecked';
  reservation_performed: false;
  note: string;
  lines: InventoryLineValidationResult[];
}

export interface AiValidationIssueExplanation {
  category: ValidationIssueCategory;
  severity: ValidationIssueSeverity;
  summary: string;
  suggested_resolution: string;
}

export interface AiValidationAnalysis {
  order_summary: string;
  validation_explanation: string;
  classified_issues: AiValidationIssueExplanation[];
  human_attention_items: string[];
  suggested_resolutions: string[];
  disclaimer: string;
}

export interface ValidationReport {
  report_version: string;
  document_id: string;
  extraction_id: string;
  extraction_version: number;
  source_type: 'pdf' | 'email' | 'structured_text';
  overall_status: 'Validated' | 'Needs Review' | 'Rejected';
  customer_validation: CustomerValidationResult;
  product_validation: ProductValidationSummary;
  quantity_validation: QuantityValidationResult;
  price_currency_validation: PriceCurrencyValidationResult;
  inventory_validation: InventoryValidationResult;
  issues: ValidationIssue[];
  issue_counts: {
    critical: number;
    warning: number;
    informational: number;
  };
  ai_analysis: AiValidationAnalysis | null;
  ai_analysis_status: AiValidationAnalysisStatus;
  ai_model_name: string | null;
  source_evidence_summary: string[];
  generated_at: string;
}

export interface WorkflowStageTemplate {
  order: number;
  stage: WorkflowStage;
  agent: string;
  description: string;
}
