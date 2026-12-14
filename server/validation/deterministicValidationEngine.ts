import type { DocumentExtraction } from '../documents/types.ts';
import {
  CustomerMatchingAgent,
  defaultCustomerMatchingAgent,
} from './agents/customerMatchingAgent.ts';
import {
  defaultInventoryValidationAgent,
  InventoryValidationAgent,
} from './agents/inventoryValidationAgent.ts';
import {
  defaultPriceCurrencyValidationAgent,
  PriceCurrencyValidationAgent,
} from './agents/priceCurrencyValidationAgent.ts';
import {
  defaultProductMatchingAgent,
  ProductMatchingAgent,
} from './agents/productMatchingAgent.ts';
import {
  defaultQuantityValidationAgent,
  QuantityValidationAgent,
} from './agents/quantityValidationAgent.ts';
import type {
  DbCustomerRecord,
  DbProductRecord,
  ValidationIssue,
  ValidationReport,
} from './types.ts';

export const VALIDATION_REPORT_VERSION = 'v1.0.0-part7';

export interface DeterministicAgentStepTrace {
  agentName: string;
  stepStatus: 'Completed' | 'Warning';
  summary: string;
  durationMs: number;
  details: Record<string, unknown>;
}

export interface DeterministicValidationOutput {
  reportWithoutAi: Omit<
    ValidationReport,
    'ai_analysis' | 'ai_analysis_status' | 'ai_model_name'
  >;
  agentTraces: DeterministicAgentStepTrace[];
}

export class DeterministicValidationEngine {
  private readonly customerAgent: CustomerMatchingAgent;
  private readonly productAgent: ProductMatchingAgent;
  private readonly quantityAgent: QuantityValidationAgent;
  private readonly priceCurrencyAgent: PriceCurrencyValidationAgent;
  private readonly inventoryAgent: InventoryValidationAgent;

  constructor(deps?: {
    customerAgent?: CustomerMatchingAgent;
    productAgent?: ProductMatchingAgent;
    quantityAgent?: QuantityValidationAgent;
    priceCurrencyAgent?: PriceCurrencyValidationAgent;
    inventoryAgent?: InventoryValidationAgent;
  }) {
    this.customerAgent = deps?.customerAgent ?? defaultCustomerMatchingAgent;
    this.productAgent = deps?.productAgent ?? defaultProductMatchingAgent;
    this.quantityAgent = deps?.quantityAgent ?? defaultQuantityValidationAgent;
    this.priceCurrencyAgent = deps?.priceCurrencyAgent ?? defaultPriceCurrencyValidationAgent;
    this.inventoryAgent = deps?.inventoryAgent ?? defaultInventoryValidationAgent;
  }

  run(params: {
    documentId: string;
    extractionId: string;
    extractionVersion: number;
    extraction: DocumentExtraction;
    organizationCustomers: DbCustomerRecord[];
    organizationProducts: DbProductRecord[];
  }): DeterministicValidationOutput {
    const { extraction } = params;
    const issues: ValidationIssue[] = [];
    const agentTraces: DeterministicAgentStepTrace[] = [];

    // 0. Completeness & order header checks (OrderAnalysisAgent deterministic baseline)
    const t0 = Date.now();
    const completenessIssues: ValidationIssue[] = [];
    if (extraction.items.length === 0) {
      completenessIssues.push({
        id: 'order-no-line-items',
        category: 'Order Completeness',
        severity: 'Critical',
        code: 'NO_ORDER_LINE_ITEMS',
        description: 'Extracted document contains zero order line items.',
        affected_field: 'items',
        item_index: null,
        extracted_value: '0 items',
        verified_database_value: null,
        source_evidence: null,
        catalog_or_inventory_evidence: null,
        suggested_action: 'Inspect source document; reject or upload a complete order document.',
        requires_human_review: true,
        authority: 'Deterministic Rule',
      });
    }
    if (!extraction.order_reference) {
      completenessIssues.push({
        id: 'order-missing-reference',
        category: 'Order Completeness',
        severity: 'Informational',
        code: 'MISSING_ORDER_REFERENCE',
        description: 'No buyer purchase order reference number was found in the source document.',
        affected_field: 'order_reference',
        item_index: null,
        extracted_value: null,
        verified_database_value: null,
        source_evidence: null,
        catalog_or_inventory_evidence: null,
        suggested_action: 'Add an internal PO reference if required by billing policy.',
        requires_human_review: false,
        authority: 'Deterministic Rule',
      });
    }
    issues.push(...completenessIssues);
    agentTraces.push({
      agentName: 'OrderAnalysisAgent',
      stepStatus: completenessIssues.some((i) => i.severity === 'Critical') ? 'Warning' : 'Completed',
      summary:
        extraction.items.length === 0
          ? 'Detected 0 extracted line items; order completeness critical flag raised.'
          : `Analyzed ${extraction.items.length} extracted line item(s) and header fields.`,
      durationMs: Math.max(1, Date.now() - t0),
      details: {
        itemCount: extraction.items.length,
        hasOrderReference: Boolean(extraction.order_reference),
        missingFieldsCount: extraction.missing_fields.length,
      },
    });

    // 1. Customer Matching Agent
    const tCust = Date.now();
    const customerOutcome = this.customerAgent.run({
      extractedCustomer: extraction.customer_information,
      organizationCustomers: params.organizationCustomers,
    });
    issues.push(...customerOutcome.issues);
    agentTraces.push({
      agentName: this.customerAgent.agentName,
      stepStatus: customerOutcome.issues.length > 0 ? 'Warning' : 'Completed',
      summary: customerOutcome.result.matched_customer
        ? `Customer "${customerOutcome.result.matched_customer.company_name}" (${customerOutcome.result.matched_customer.customer_code}) matched via ${customerOutcome.result.match_basis}.`
        : `Customer validation result: ${customerOutcome.result.status} (${customerOutcome.result.candidate_matches.length} candidate(s)).`,
      durationMs: Math.max(1, Date.now() - tCust),
      details: {
        status: customerOutcome.result.status,
        matchBasis: customerOutcome.result.match_basis,
        candidateCount: customerOutcome.result.candidate_matches.length,
      },
    });

    // 2. Product & SKU Matching Agent
    const tProd = Date.now();
    const productOutcome = this.productAgent.run({
      items: extraction.items,
      organizationProducts: params.organizationProducts,
    });
    issues.push(...productOutcome.issues);
    agentTraces.push({
      agentName: this.productAgent.agentName,
      stepStatus: productOutcome.issues.length > 0 ? 'Warning' : 'Completed',
      summary: `Matched ${productOutcome.summary.matched_count}/${productOutcome.summary.total_lines} product line(s) against catalog.`,
      durationMs: Math.max(1, Date.now() - tProd),
      details: {
        status: productOutcome.summary.status,
        matchedCount: productOutcome.summary.matched_count,
        flaggedCount: productOutcome.summary.unmatched_or_flagged_count,
      },
    });

    // 3. Quantity Validation Agent
    const tQty = Date.now();
    const quantityOutcome = this.quantityAgent.run({
      items: extraction.items,
      productLines: productOutcome.summary.lines,
    });
    issues.push(...quantityOutcome.issues);
    agentTraces.push({
      agentName: this.quantityAgent.agentName,
      stepStatus: quantityOutcome.issues.length > 0 ? 'Warning' : 'Completed',
      summary: `Quantity status: ${quantityOutcome.result.status} (${quantityOutcome.result.total_requested_units} total units).`,
      durationMs: Math.max(1, Date.now() - tQty),
      details: {
        status: quantityOutcome.result.status,
        totalUnits: quantityOutcome.result.total_requested_units,
        duplicateSkus: quantityOutcome.result.duplicate_skus,
      },
    });

    // 4. Price & Currency Validation Agent
    const tPrice = Date.now();
    const priceOutcome = this.priceCurrencyAgent.run({
      extractedCurrency: extraction.currency,
      items: extraction.items,
      productLines: productOutcome.summary.lines,
    });
    issues.push(...priceOutcome.issues);
    agentTraces.push({
      agentName: this.priceCurrencyAgent.agentName,
      stepStatus: priceOutcome.issues.some((i) => i.severity !== 'Informational')
        ? 'Warning'
        : 'Completed',
      summary: `Price & currency validation: ${priceOutcome.result.status}.`,
      durationMs: Math.max(1, Date.now() - tPrice),
      details: {
        status: priceOutcome.result.status,
        extractedCurrency: priceOutcome.result.extracted_currency,
        catalogCurrencies: priceOutcome.result.catalog_currencies,
      },
    });

    // 5. Inventory Validation Agent (read-only availability check, no reservation)
    const tInv = Date.now();
    const inventoryOutcome = this.inventoryAgent.run({
      items: extraction.items,
      productLines: productOutcome.summary.lines,
      organizationProducts: params.organizationProducts,
    });
    issues.push(...inventoryOutcome.issues);
    agentTraces.push({
      agentName: this.inventoryAgent.agentName,
      stepStatus: inventoryOutcome.issues.length > 0 ? 'Warning' : 'Completed',
      summary: `Inventory availability check: ${inventoryOutcome.result.status} (read-only; no stock reserved).`,
      durationMs: Math.max(1, Date.now() - tInv),
      details: {
        status: inventoryOutcome.result.status,
        reservationPerformed: false,
      },
    });

    const criticalCount = issues.filter((i) => i.severity === 'Critical').length;
    const warningCount = issues.filter((i) => i.severity === 'Warning').length;
    const infoCount = issues.filter((i) => i.severity === 'Informational').length;

    const allQuantitiesInvalid =
      extraction.items.length > 0 &&
      quantityOutcome.result.lines.every((l) => l.status === 'Invalid' || l.status === 'Missing');

    let overallStatus: 'Validated' | 'Needs Review' | 'Rejected';
    if (extraction.items.length === 0 || allQuantitiesInvalid) {
      overallStatus = 'Rejected';
    } else if (criticalCount > 0 || warningCount > 0) {
      overallStatus = 'Needs Review';
    } else {
      overallStatus = 'Validated';
    }

    const sourceEvidenceSummary = [
      ...(extraction.customer_information.source_snippet
        ? [
            `Customer${
              extraction.customer_information.page_number
                ? ` (P.${extraction.customer_information.page_number})`
                : ''
            }: "${extraction.customer_information.source_snippet}"`,
          ]
        : []),
      ...extraction.items
        .slice(0, 8)
        .map(
          (item, i) =>
            `Line ${i + 1}${item.page_number ? ` (P.${item.page_number})` : ''}: "${item.source_text}"`
        ),
    ];

    return {
      reportWithoutAi: {
        report_version: VALIDATION_REPORT_VERSION,
        document_id: params.documentId,
        extraction_id: params.extractionId,
        extraction_version: params.extractionVersion,
        source_type: extraction.source_type,
        overall_status: overallStatus,
        customer_validation: customerOutcome.result,
        product_validation: productOutcome.summary,
        quantity_validation: quantityOutcome.result,
        price_currency_validation: priceOutcome.result,
        inventory_validation: inventoryOutcome.result,
        issues,
        issue_counts: {
          critical: criticalCount,
          warning: warningCount,
          informational: infoCount,
        },
        source_evidence_summary: sourceEvidenceSummary,
        generated_at: new Date().toISOString(),
      },
      agentTraces,
    };
  }
}

export const defaultDeterministicValidationEngine = new DeterministicValidationEngine();
