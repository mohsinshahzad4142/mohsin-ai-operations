import type { SupabaseClient } from '@supabase/supabase-js';
import type { Schema } from '@google/genai';
import type { OrgRole } from '../middleware/authMiddleware.ts';

export type AiAnalysisCategory =
  | 'general_assistance'
  | 'order_extraction'
  | 'product_identification'
  | 'customer_analysis'
  | 'inventory_analysis'
  | 'operation_summary';

export type AiCertaintyClassification =
  | 'Clearly Identified'
  | 'Inferred'
  | 'Missing'
  | 'Ambiguous'
  | 'Unverified';

export type AiDescriptiveConfidence =
  | 'High Clarity'
  | 'Moderate Clarity'
  | 'Low Clarity'
  | 'Unverified';

export interface AiClassifiedFact {
  field: string;
  value: string;
  classification: AiCertaintyClassification;
  verificationNote: string;
}

export interface AiExtractedOrderLineItem {
  rawText: string;
  requestedSku: string | null;
  matchedProductId: string | null;
  matchedSku: string | null;
  matchedProductName: string | null;
  quantity: number | null;
  unit: string | null;
  skuStatus: 'Verified Catalog SKU' | 'Possible Match' | 'Unknown SKU';
  stockNote: string | null;
  classification: AiCertaintyClassification;
  requiresValidation: boolean;
}

export interface AiOrderIntentProposal {
  customerReference: {
    rawName: string | null;
    matchedCustomerId: string | null;
    matchedCustomerCode: string | null;
    matchedCompanyName: string | null;
    classification: AiCertaintyClassification;
  };
  lineItems: AiExtractedOrderLineItem[];
  deliveryInstructions: string | null;
  requestedDeliveryDate: string | null;
  executionMode: 'Proposal Only';
  requiresHumanValidation: boolean;
}

export interface AiProductSuggestion {
  queryReference: string;
  suggestedSku: string | null;
  suggestedProductName: string | null;
  matchedInCatalog: boolean;
  classification: AiCertaintyClassification;
  rationale: string;
}

export interface AiInventoryInsight {
  sku: string | null;
  productName: string;
  observation: string;
  urgency: 'Normal' | 'Attention Needed' | 'Critical';
  classification: AiCertaintyClassification;
}

export interface StructuredAiBusinessResponse {
  category: AiAnalysisCategory;
  promptVersion: string;
  summary: string;
  confidenceLabel: AiDescriptiveConfidence;
  requiresValidation: boolean;
  classifiedFacts: AiClassifiedFact[];
  missingInformation: string[];
  ambiguousInformation: string[];
  warnings: string[];
  recommendedNextSteps: string[];
  orderProposal: AiOrderIntentProposal | null;
  productSuggestions: AiProductSuggestion[];
  inventoryInsights: AiInventoryInsight[];
}

export interface AiUsageMetadataSummary {
  requestId: string;
  model: string;
  requestType: AiAnalysisCategory | 'chat' | 'order_validation' | 'document_extraction';
  inputTokens: number | null;
  outputTokens: number | null;
  tokenCountSource: 'provider_reported' | 'unavailable';
  status: 'success' | 'error';
  durationMs?: number | null;
  correlationId?: string | null;
  timestamp: string;
}

export interface AiOrganizationCustomerSummary {
  id: string;
  customer_code: string;
  company_name: string;
  is_archived: boolean;
}

export interface AiOrganizationProductSummary {
  id: string;
  sku: string;
  name: string;
  category: string | null;
  unit: string;
  currency: string;
  stock_quantity: number;
  reserved_quantity: number;
  minimum_stock_level: number;
  is_active: boolean;
}

export interface AiOrganizationOrderSummary {
  id: string;
  order_number: string;
  order_date: string;
  status: string;
  source: string;
  customer_id: string;
  total_amount: number | null;
  currency: string;
}

export interface AiOrganizationContext {
  organization: {
    id: string;
    name: string;
    role: OrgRole;
  };
  customers: AiOrganizationCustomerSummary[];
  products: AiOrganizationProductSummary[];
  lowStockProducts: AiOrganizationProductSummary[];
  recentOrders: AiOrganizationOrderSummary[];
  contextNotes: string[];
}

export interface AiChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiGenerateStructuredRequest {
  model: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Schema;
  thinkingLevel?: 'LOW' | 'MEDIUM' | 'HIGH';
  signal?: AbortSignal;
}

export interface AiGenerateStructuredResult {
  rawText: string;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  tokenCountSource: 'provider_reported' | 'unavailable';
}

export interface AiLanguageModelProvider {
  readonly providerName: 'google-gemini';
  isConfigured(): boolean;
  generateStructuredContent(
    request: AiGenerateStructuredRequest
  ): Promise<AiGenerateStructuredResult>;
}

export interface AiUsageRecord {
  requestId: string;
  organizationId: string;
  userId: string;
  provider: 'google-gemini';
  modelName: string;
  requestType: AiAnalysisCategory | 'chat' | 'order_validation' | 'document_extraction';
  inputTokens: number | null;
  outputTokens: number | null;
  tokenCountSource: 'provider_reported' | 'unavailable';
  requestStatus: 'success' | 'error';
  errorCode: string | null;
  durationMs?: number | null;
  correlationId?: string | null;
  createdAt: string;
}

export interface AiUsageTracker {
  recordUsage(record: AiUsageRecord, supabase?: SupabaseClient): Promise<void>;
  listRecentUsage(
    organizationId: string,
    limit: number,
    supabase?: SupabaseClient
  ): Promise<AiUsageMetadataSummary[]>;
}
