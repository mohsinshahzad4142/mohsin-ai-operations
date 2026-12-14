import type { ExtractedDocumentLineItem } from '../../documents/types.ts';
import type {
  ProductLineValidationResult,
  QuantityLineValidationResult,
  QuantityValidationResult,
  ValidationIssue,
} from '../types.ts';

const BULK_ABSOLUTE_THRESHOLD = 500;

export class QuantityValidationAgent {
  readonly agentName = 'QuantityValidationAgent';

  run(params: {
    items: ExtractedDocumentLineItem[];
    productLines: ProductLineValidationResult[];
  }): {
    result: QuantityValidationResult;
    issues: ValidationIssue[];
  } {
    const issues: ValidationIssue[] = [];
    const lines: QuantityLineValidationResult[] = [];

    // Track duplicate SKUs / matched product IDs across lines
    const skuLineIndices = new Map<string, number[]>();
    params.items.forEach((item, idx) => {
      const matched = params.productLines[idx]?.matched_product;
      const key = matched
        ? `prod:${matched.id}`
        : item.sku?.trim()
          ? `sku:${item.sku.trim().toLowerCase()}`
          : null;
      if (key) {
        const list = skuLineIndices.get(key) ?? [];
        list.push(idx);
        skuLineIndices.set(key, list);
      }
    });

    const duplicateSkus: string[] = [];
    for (const [key, indices] of skuLineIndices.entries()) {
      if (indices.length > 1) {
        const sampleIdx = indices[0];
        const label =
          params.productLines[sampleIdx]?.matched_product?.sku ??
          params.items[sampleIdx]?.sku ??
          key;
        duplicateSkus.push(label);
        issues.push({
          id: `qty-duplicate-${label}`,
          category: 'Quantity',
          severity: 'Warning',
          code: 'DUPLICATE_PRODUCT_LINES',
          description: `Product/SKU "${label}" appears on ${indices.length} separate lines (lines ${indices
            .map((i) => i + 1)
            .join(', ')}). Verify cumulative quantity.`,
          affected_field: 'items',
          item_index: sampleIdx,
          extracted_value: indices
            .map((i) => `Line ${i + 1}: ${params.items[i].quantity ?? 'missing'}`)
            .join('; '),
          verified_database_value: label,
          source_evidence: `Lines ${indices.map((i) => i + 1).join(', ')}`,
          catalog_or_inventory_evidence: null,
          suggested_action: 'Confirm whether duplicate product lines should be consolidated or kept separate.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });
      }
    }

    let totalUnits = 0;

    params.items.forEach((item, idx) => {
      const lineNum = idx + 1;
      const qty = item.quantity;
      const notes: string[] = [];
      const sourceEvidence = `${item.page_number ? `Page ${item.page_number}: ` : ''}"${item.source_text}"`;
      const matched = params.productLines[idx]?.matched_product ?? null;

      const prodKey = matched
        ? `prod:${matched.id}`
        : item.sku?.trim()
          ? `sku:${item.sku.trim().toLowerCase()}`
          : null;
      const isDuplicateLine = Boolean(prodKey && (skuLineIndices.get(prodKey)?.length ?? 0) > 1);

      if (qty === null || qty === undefined) {
        notes.push('Quantity is missing from extracted line item.');
        issues.push({
          id: `qty-missing-line-${lineNum}`,
          category: 'Quantity',
          severity: 'Critical',
          code: 'QUANTITY_MISSING',
          description: `Line ${lineNum}: Order quantity is missing.`,
          affected_field: `items[${idx}].quantity`,
          item_index: idx,
          extracted_value: null,
          verified_database_value: null,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: null,
          suggested_action: 'Enter or confirm the ordered quantity from the source document.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_quantity: null,
          extracted_unit: item.unit,
          status: 'Missing',
          notes,
          requires_human_review: true,
        });
        return;
      }

      if (!Number.isFinite(qty) || qty <= 0) {
        notes.push('Quantity must be greater than zero.');
        issues.push({
          id: `qty-invalid-line-${lineNum}`,
          category: 'Quantity',
          severity: 'Critical',
          code: 'QUANTITY_NON_POSITIVE',
          description: `Line ${lineNum}: Quantity (${qty}) is zero or negative and cannot form a valid order line.`,
          affected_field: `items[${idx}].quantity`,
          item_index: idx,
          extracted_value: String(qty),
          verified_database_value: null,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: null,
          suggested_action: 'Verify whether this line is a cancellation, credit, or typo before proceeding.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_quantity: qty,
          extracted_unit: item.unit,
          status: 'Invalid',
          notes,
          requires_human_review: true,
        });
        return;
      }

      totalUnits += qty;
      let status: QuantityLineValidationResult['status'] = isDuplicateLine ? 'Duplicate Line' : 'Valid';
      let requiresReview = isDuplicateLine;

      if (!Number.isInteger(qty)) {
        notes.push(`Non-integer quantity (${qty}); catalog inventory tracks whole units.`);
        requiresReview = true;
        status = 'Bulk Review';
        issues.push({
          id: `qty-fractional-line-${lineNum}`,
          category: 'Quantity',
          severity: 'Warning',
          code: 'QUANTITY_NON_INTEGER',
          description: `Line ${lineNum}: Fractional quantity (${qty}) requires confirmation for integer-unit fulfillment.`,
          affected_field: `items[${idx}].quantity`,
          item_index: idx,
          extracted_value: String(qty),
          verified_database_value: matched ? `Unit: ${matched.unit}` : null,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: null,
          suggested_action: 'Confirm unit of measure or round quantity to whole catalog units.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });
      }

      if (qty >= BULK_ABSOLUTE_THRESHOLD) {
        notes.push(
          `Large bulk quantity (${qty} units) flagged for review — legitimate bulk orders are not auto-rejected.`
        );
        requiresReview = true;
        status = 'Bulk Review';
        issues.push({
          id: `qty-bulk-line-${lineNum}`,
          category: 'Quantity',
          severity: 'Warning',
          code: 'UNUSUAL_BULK_QUANTITY',
          description: `Line ${lineNum}: High quantity (${qty}) flagged for bulk-order confirmation (not automatically rejected).`,
          affected_field: `items[${idx}].quantity`,
          item_index: idx,
          extracted_value: String(qty),
          verified_database_value: matched
            ? `Available stock: ${matched.available_quantity} ${matched.unit}`
            : null,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: null,
          suggested_action: 'Confirm wholesale bulk quantity and delivery schedule with the buyer.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });
      }

      lines.push({
        item_index: idx,
        extracted_quantity: qty,
        extracted_unit: item.unit,
        status,
        notes,
        requires_human_review: requiresReview,
      });
    });

    const hasInvalid = lines.some((l) => l.status === 'Invalid' || l.status === 'Missing');
    const hasReview = lines.some((l) => l.requires_human_review);

    return {
      result: {
        status: hasInvalid ? 'Invalid' : hasReview ? 'Needs Review' : 'Valid',
        total_requested_units: Math.round(totalUnits * 10000) / 10000,
        duplicate_skus: duplicateSkus,
        lines,
      },
      issues,
    };
  }
}

export const defaultQuantityValidationAgent = new QuantityValidationAgent();
