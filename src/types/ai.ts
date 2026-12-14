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
  requestType: AiAnalysisCategory | 'chat';
  inputTokens: number | null;
  outputTokens: number | null;
  tokenCountSource: 'provider_reported' | 'unavailable';
  status: 'success' | 'error';
  timestamp: string;
}

export interface AiProcessResponse {
  result: StructuredAiBusinessResponse;
  usage: AiUsageMetadataSummary;
  usedOrganizationContext: boolean;
}

export interface AiConfigurationStatus {
  configured: boolean;
  model: string;
  provider: 'google-gemini';
  timeoutMs: number;
  rateLimitPerMinute: number;
  message: string;
  recentUsage: AiUsageMetadataSummary[];
}

export interface AiAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  category: AiAnalysisCategory;
  timestamp: string;
  structured?: StructuredAiBusinessResponse;
  usage?: AiUsageMetadataSummary;
  error?: string;
}
