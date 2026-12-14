import { AiServiceError } from './errorHandler.ts';
import { AI_PROMPT_VERSION } from './prompts.ts';
import type {
  AiAnalysisCategory,
  AiCertaintyClassification,
  AiClassifiedFact,
  AiDescriptiveConfidence,
  AiExtractedOrderLineItem,
  AiInventoryInsight,
  AiOrderIntentProposal,
  AiOrganizationContext,
  AiProductSuggestion,
  StructuredAiBusinessResponse,
} from './types.ts';

const VALID_CATEGORIES = new Set<AiAnalysisCategory>([
  'general_assistance',
  'order_extraction',
  'product_identification',
  'customer_analysis',
  'inventory_analysis',
  'operation_summary',
]);

const VALID_CERTAINTY = new Set<AiCertaintyClassification>([
  'Clearly Identified',
  'Inferred',
  'Missing',
  'Ambiguous',
  'Unverified',
]);

const VALID_CONFIDENCE = new Set<AiDescriptiveConfidence>([
  'High Clarity',
  'Moderate Clarity',
  'Low Clarity',
  'Unverified',
]);

function stripCodeFences(rawText: string): string {
  const trimmed = rawText.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function asNonEmptyString(value: unknown, maxLen = 4000): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function asNullableString(value: unknown, maxLen = 500): string | null {
  return asNonEmptyString(value, maxLen);
}

function asStringArray(value: unknown, maxItems = 25, maxLen = 400): string[] {
  if (!Array.isArray(value)) return [];
  const results: string[] = [];
  for (const item of value) {
    const clean = asNonEmptyString(item, maxLen);
    if (clean) {
      results.push(clean);
      if (results.length >= maxItems) break;
    }
  }
  return results;
}

function normalizeCertainty(
  value: unknown,
  fallback: AiCertaintyClassification = 'Unverified'
): AiCertaintyClassification {
  if (typeof value === 'string' && VALID_CERTAINTY.has(value as AiCertaintyClassification)) {
    return value as AiCertaintyClassification;
  }
  return fallback;
}

function normalizeConfidence(
  value: unknown,
  fallback: AiDescriptiveConfidence = 'Unverified'
): AiDescriptiveConfidence {
  if (typeof value === 'string' && VALID_CONFIDENCE.has(value as AiDescriptiveConfidence)) {
    return value as AiDescriptiveConfidence;
  }
  return fallback;
}

function validateClassifiedFacts(raw: unknown): AiClassifiedFact[] {
  if (!Array.isArray(raw)) return [];
  const items: AiClassifiedFact[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const field = asNonEmptyString(obj.field, 120);
    const value = asNonEmptyString(obj.value, 400);
    if (!field || !value) continue;
    items.push({
      field,
      value,
      classification: normalizeCertainty(obj.classification),
      verificationNote:
        asNonEmptyString(obj.verificationNote, 300) ?? 'Requires operator verification.',
    });
    if (items.length >= 25) break;
  }
  return items;
}

function reconcileOrderLineItem(
  rawItem: Record<string, unknown>,
  context: AiOrganizationContext | null | undefined,
  warnings: string[]
): AiExtractedOrderLineItem | null {
  const rawText = asNonEmptyString(rawItem.rawText, 300);
  if (!rawText) return null;

  const requestedSku = asNullableString(rawItem.requestedSku, 80);
  const rawMatchedProductId = asNullableString(rawItem.matchedProductId, 80);
  const rawMatchedSku = asNullableString(rawItem.matchedSku, 80);
  const rawQuantity =
    typeof rawItem.quantity === 'number' && Number.isFinite(rawItem.quantity) && rawItem.quantity > 0
      ? Math.round(rawItem.quantity * 1000) / 1000
      : null;
  const rawUnit = asNullableString(rawItem.unit, 40);

  if (!context || context.products.length === 0) {
    const labelSku = requestedSku ?? rawMatchedSku ?? 'item';
    warnings.push(
      `SKU "${labelSku}" could not be verified because no authorized product catalog snapshot was loaded.`
    );
    return {
      rawText,
      requestedSku: requestedSku ?? rawMatchedSku,
      matchedProductId: null,
      matchedSku: null,
      matchedProductName: null,
      quantity: rawQuantity,
      unit: rawUnit,
      skuStatus: 'Unknown SKU',
      stockNote: 'Catalog context not available; verify SKU and stock before order creation.',
      classification: 'Unverified',
      requiresValidation: true,
    };
  }

  const lookupSku = (requestedSku ?? rawMatchedSku ?? '').trim().toLowerCase();
  const catalogMatch = context.products.find(
    (product) =>
      (rawMatchedProductId && product.id === rawMatchedProductId) ||
      (lookupSku && product.sku.trim().toLowerCase() === lookupSku)
  );

  if (catalogMatch) {
    const availableToPromise = Math.max(
      0,
      catalogMatch.stock_quantity - catalogMatch.reserved_quantity
    );
    const shortStock = rawQuantity !== null && rawQuantity > availableToPromise;
    const stockNote = shortStock
      ? `Insufficient available stock (${availableToPromise} ${catalogMatch.unit} available, ${rawQuantity} requested).`
      : `Available to promise: ${availableToPromise} ${catalogMatch.unit} (on hand: ${catalogMatch.stock_quantity}).`;

    if (shortStock) {
      warnings.push(
        `Requested quantity (${rawQuantity}) for ${catalogMatch.sku} exceeds available stock (${availableToPromise}).`
      );
    }

    return {
      rawText,
      requestedSku: requestedSku ?? catalogMatch.sku,
      matchedProductId: catalogMatch.id,
      matchedSku: catalogMatch.sku,
      matchedProductName: catalogMatch.name,
      quantity: rawQuantity,
      unit: rawUnit ?? catalogMatch.unit,
      skuStatus: catalogMatch.is_active ? 'Verified Catalog SKU' : 'Possible Match',
      stockNote,
      classification:
        rawQuantity === null
          ? 'Ambiguous'
          : catalogMatch.is_active
            ? 'Clearly Identified'
            : 'Unverified',
      requiresValidation: rawQuantity === null || shortStock || !catalogMatch.is_active,
    };
  }

  const unknownSkuLabel = requestedSku ?? rawMatchedSku ?? rawText;
  warnings.push(
    `Requested SKU "${unknownSkuLabel}" was not found in the organization catalog and is flagged as Unknown SKU.`
  );
  return {
    rawText,
    requestedSku: requestedSku ?? rawMatchedSku,
    matchedProductId: null,
    matchedSku: null,
    matchedProductName: null,
    quantity: rawQuantity,
    unit: rawUnit,
    skuStatus: 'Unknown SKU',
    stockNote: 'SKU not found in verified organization product catalog.',
    classification: 'Unverified',
    requiresValidation: true,
  };
}

function validateOrderProposal(
  rawProposal: unknown,
  context: AiOrganizationContext | null | undefined,
  warnings: string[]
): AiOrderIntentProposal | null {
  if (rawProposal === null || rawProposal === undefined) return null;
  if (typeof rawProposal !== 'object') {
    throw new AiServiceError({
      code: 'AI_INVALID_OUTPUT',
      httpStatus: 502,
      retryable: false,
      userMessage: 'AI returned an invalid order proposal object.',
    });
  }

  const proposal = rawProposal as Record<string, unknown>;
  const rawCustomer =
    proposal.customerReference && typeof proposal.customerReference === 'object'
      ? (proposal.customerReference as Record<string, unknown>)
      : {};

  const rawName = asNullableString(rawCustomer.rawName, 200);
  const rawCustomerId = asNullableString(rawCustomer.matchedCustomerId, 80);
  const rawCustomerCode = asNullableString(rawCustomer.matchedCustomerCode, 80);

  let matchedCustomer: AiOrganizationContext['customers'][number] | undefined;
  if (context && context.customers.length > 0) {
    matchedCustomer = context.customers.find(
      (c) =>
        (rawCustomerId && c.id === rawCustomerId) ||
        (rawCustomerCode &&
          c.customer_code.trim().toLowerCase() === rawCustomerCode.trim().toLowerCase()) ||
        (rawName && c.company_name.trim().toLowerCase() === rawName.trim().toLowerCase())
    );
  }

  let customerClassification: AiCertaintyClassification;
  if (!rawName && !matchedCustomer) {
    customerClassification = 'Missing';
  } else if (matchedCustomer) {
    customerClassification = matchedCustomer.is_archived ? 'Unverified' : 'Clearly Identified';
    if (matchedCustomer.is_archived) {
      warnings.push(
        `Matched customer "${matchedCustomer.company_name}" is currently archived and requires verification.`
      );
    }
  } else {
    customerClassification = 'Unverified';
    if (rawName) {
      warnings.push(
        `Customer reference "${rawName}" could not be strictly matched to an active customer record.`
      );
    }
  }

  const rawLineItems = Array.isArray(proposal.lineItems) ? proposal.lineItems : [];
  const lineItems: AiExtractedOrderLineItem[] = [];
  for (const item of rawLineItems) {
    if (!item || typeof item !== 'object') continue;
    const validated = reconcileOrderLineItem(item as Record<string, unknown>, context, warnings);
    if (validated) {
      lineItems.push(validated);
      if (lineItems.length >= 50) break;
    }
  }

  return {
    customerReference: {
      rawName,
      matchedCustomerId: matchedCustomer?.id ?? null,
      matchedCustomerCode: matchedCustomer?.customer_code ?? null,
      matchedCompanyName: matchedCustomer?.company_name ?? null,
      classification: customerClassification,
    },
    lineItems,
    deliveryInstructions: asNullableString(proposal.deliveryInstructions, 500),
    requestedDeliveryDate: asNullableString(proposal.requestedDeliveryDate, 80),
    executionMode: 'Proposal Only',
    requiresHumanValidation: true,
  };
}

function validateProductSuggestions(
  raw: unknown,
  context: AiOrganizationContext | null | undefined
): AiProductSuggestion[] {
  if (!Array.isArray(raw)) return [];
  const suggestions: AiProductSuggestion[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const queryReference = asNonEmptyString(obj.queryReference, 200);
    const rationale = asNonEmptyString(obj.rationale, 400);
    if (!queryReference || !rationale) continue;

    const rawSku = asNullableString(obj.suggestedSku, 80);
    const matched =
      rawSku && context
        ? context.products.find((p) => p.sku.trim().toLowerCase() === rawSku.trim().toLowerCase())
        : undefined;

    suggestions.push({
      queryReference,
      suggestedSku: matched ? matched.sku : rawSku,
      suggestedProductName: matched ? matched.name : asNullableString(obj.suggestedProductName, 200),
      matchedInCatalog: Boolean(matched),
      classification: matched
        ? normalizeCertainty(obj.classification, 'Inferred')
        : 'Unverified',
      rationale,
    });
    if (suggestions.length >= 20) break;
  }
  return suggestions;
}

function validateInventoryInsights(raw: unknown): AiInventoryInsight[] {
  if (!Array.isArray(raw)) return [];
  const validUrgency = new Set(['Normal', 'Attention Needed', 'Critical']);
  const insights: AiInventoryInsight[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const productName = asNonEmptyString(obj.productName, 200);
    const observation = asNonEmptyString(obj.observation, 400);
    if (!productName || !observation) continue;
    const urgency =
      typeof obj.urgency === 'string' && validUrgency.has(obj.urgency)
        ? (obj.urgency as AiInventoryInsight['urgency'])
        : 'Attention Needed';
    insights.push({
      sku: asNullableString(obj.sku, 80),
      productName,
      observation,
      urgency,
      classification: normalizeCertainty(obj.classification, 'Clearly Identified'),
    });
    if (insights.length >= 30) break;
  }
  return insights;
}

export function parseAndValidateStructuredResponse(params: {
  rawText: string;
  requestedCategory: AiAnalysisCategory;
  organizationContext?: AiOrganizationContext | null;
}): StructuredAiBusinessResponse {
  const cleaned = stripCodeFences(params.rawText);
  if (!cleaned) {
    throw new AiServiceError({
      code: 'AI_EMPTY_RESPONSE',
      httpStatus: 502,
      retryable: false,
      userMessage: 'Gemini returned an empty response.',
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new AiServiceError({
      code: 'AI_INVALID_OUTPUT',
      httpStatus: 502,
      retryable: false,
      userMessage: 'AI response could not be parsed as valid structured JSON.',
    });
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new AiServiceError({
      code: 'AI_INVALID_OUTPUT',
      httpStatus: 502,
      retryable: false,
      userMessage: 'AI response did not match the expected structured JSON object format.',
    });
  }

  const obj = parsed as Record<string, unknown>;
  const summary = asNonEmptyString(obj.summary, 2000);
  if (!summary) {
    throw new AiServiceError({
      code: 'AI_INVALID_OUTPUT',
      httpStatus: 502,
      retryable: false,
      userMessage: 'AI structured response omitted the required summary field.',
    });
  }

  const category =
    typeof obj.category === 'string' && VALID_CATEGORIES.has(obj.category as AiAnalysisCategory)
      ? (obj.category as AiAnalysisCategory)
      : params.requestedCategory;

  const warnings = asStringArray(obj.warnings, 25, 400);
  const missingInformation = asStringArray(obj.missingInformation, 25, 400);
  const ambiguousInformation = asStringArray(obj.ambiguousInformation, 25, 400);
  const recommendedNextSteps = asStringArray(obj.recommendedNextSteps, 25, 400);
  const classifiedFacts = validateClassifiedFacts(obj.classifiedFacts);
  const orderProposal = validateOrderProposal(
    obj.orderProposal,
    params.organizationContext,
    warnings
  );
  const productSuggestions = validateProductSuggestions(
    obj.productSuggestions,
    params.organizationContext
  );
  const inventoryInsights = validateInventoryInsights(obj.inventoryInsights);

  const dedupedWarnings = Array.from(new Set(warnings));
  const hasUnverifiedItems = Boolean(
    orderProposal?.lineItems.some(
      (item) => item.requiresValidation || item.skuStatus === 'Unknown SKU'
    )
  );
  const requiresValidation =
    Boolean(obj.requiresValidation) ||
    hasUnverifiedItems ||
    missingInformation.length > 0 ||
    ambiguousInformation.length > 0 ||
    orderProposal !== null;

  let confidenceLabel = normalizeConfidence(obj.confidenceLabel);
  if (hasUnverifiedItems && confidenceLabel === 'High Clarity') {
    confidenceLabel = 'Moderate Clarity';
  }

  return {
    category,
    promptVersion: AI_PROMPT_VERSION,
    summary,
    confidenceLabel,
    requiresValidation,
    classifiedFacts,
    missingInformation,
    ambiguousInformation,
    warnings: dedupedWarnings,
    recommendedNextSteps,
    orderProposal,
    productSuggestions,
    inventoryInsights,
  };
}
