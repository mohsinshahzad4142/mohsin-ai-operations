import type { ExtractedDocumentLineItem } from '../../documents/types.ts';
import type {
  PriceCurrencyValidationResult,
  PriceLineValidationResult,
  ProductLineValidationResult,
  ValidationIssue,
} from '../types.ts';

export class PriceCurrencyValidationAgent {
  readonly agentName = 'PriceCurrencyValidationAgent';

  run(params: {
    extractedCurrency: string | null;
    items: ExtractedDocumentLineItem[];
    productLines: ProductLineValidationResult[];
  }): {
    result: PriceCurrencyValidationResult;
    issues: ValidationIssue[];
  } {
    const issues: ValidationIssue[] = [];
    const lines: PriceLineValidationResult[] = [];

    const normalizedCurrency = params.extractedCurrency?.trim().toUpperCase() || null;
    const catalogCurrenciesSet = new Set<string>();

    let hasCurrencyMismatch = false;
    let hasNeedsReview = false;

    params.items.forEach((item, idx) => {
      const lineNum = idx + 1;
      const matched = params.productLines[idx]?.matched_product ?? null;
      const sourceEvidence = `${item.page_number ? `Page ${item.page_number}: ` : ''}"${item.source_text}"`;
      const notes: string[] = [];

      if (!matched) {
        lines.push({
          item_index: idx,
          extracted_unit_price: item.unit_price,
          extracted_line_total: item.line_total,
          extracted_currency: normalizedCurrency,
          catalog_unit_price: null,
          catalog_currency: null,
          price_difference: null,
          price_difference_percent: null,
          status: 'Unchecked (Unmatched Product)',
          notes: ['Cannot compare catalog pricing until product SKU is matched.'],
          requires_human_review: true,
        });
        hasNeedsReview = true;
        return;
      }

      const catalogCurrency = matched.currency.trim().toUpperCase();
      catalogCurrenciesSet.add(catalogCurrency);

      // Currency check
      if (normalizedCurrency && normalizedCurrency !== catalogCurrency) {
        hasCurrencyMismatch = true;
        hasNeedsReview = true;
        notes.push(
          `Currency mismatch: document states ${normalizedCurrency}, catalog lists ${catalogCurrency}.`
        );
        issues.push({
          id: `currency-mismatch-line-${lineNum}`,
          category: 'Price & Currency',
          severity: 'Critical',
          code: 'CURRENCY_MISMATCH',
          description: `Line ${lineNum} (${matched.sku}): Document currency "${normalizedCurrency}" does not match catalog currency "${catalogCurrency}".`,
          affected_field: 'currency',
          item_index: idx,
          extracted_value: normalizedCurrency,
          verified_database_value: catalogCurrency,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: `${matched.sku} catalog selling price: ${matched.selling_price.toFixed(2)} ${catalogCurrency}`,
          suggested_action: 'Verify currency conversion or contract currency before creating an order.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_unit_price: item.unit_price,
          extracted_line_total: item.line_total,
          extracted_currency: normalizedCurrency,
          catalog_unit_price: matched.selling_price,
          catalog_currency: catalogCurrency,
          price_difference: null,
          price_difference_percent: null,
          status: 'Currency Mismatch',
          notes,
          requires_human_review: true,
        });
        return;
      }

      if (item.unit_price === null || item.unit_price === undefined) {
        hasNeedsReview = true;
        notes.push(
          `Extracted unit price missing. Catalog selling price is ${matched.selling_price.toFixed(2)} ${catalogCurrency} (displayed separately; not auto-applied).`
        );
        issues.push({
          id: `price-missing-line-${lineNum}`,
          category: 'Price & Currency',
          severity: 'Warning',
          code: 'MISSING_EXTRACTED_PRICE',
          description: `Line ${lineNum} (${matched.sku}): Unit price was not stated in the document. Catalog reference is ${matched.selling_price.toFixed(2)} ${catalogCurrency}.`,
          affected_field: `items[${idx}].unit_price`,
          item_index: idx,
          extracted_value: null,
          verified_database_value: `${matched.selling_price.toFixed(2)} ${catalogCurrency}`,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: `Catalog selling price (${matched.sku})`,
          suggested_action: 'Confirm whether to apply standard catalog pricing or a customer-specific contract rate.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_unit_price: null,
          extracted_line_total: item.line_total,
          extracted_currency: normalizedCurrency,
          catalog_unit_price: matched.selling_price,
          catalog_currency: catalogCurrency,
          price_difference: null,
          price_difference_percent: null,
          status: 'Missing Extracted Price',
          notes,
          requires_human_review: true,
        });
        return;
      }

      const diff = Math.round((item.unit_price - matched.selling_price) * 100) / 100;
      const pct =
        matched.selling_price > 0
          ? Math.round((Math.abs(diff) / matched.selling_price) * 1000) / 10
          : item.unit_price > 0
            ? 100
            : 0;

      // Line total arithmetic consistency check (when no separate line discount/tax string obscures gross)
      if (
        item.quantity !== null &&
        item.quantity > 0 &&
        item.line_total !== null &&
        !item.discount &&
        !item.tax
      ) {
        const expectedTotal = Math.round(item.quantity * item.unit_price * 100) / 100;
        if (Math.abs(expectedTotal - item.line_total) > 0.05) {
          hasNeedsReview = true;
          notes.push(
            `Extracted line total (${item.line_total.toFixed(2)}) differs from qty × unit price (${expectedTotal.toFixed(2)}).`
          );
          issues.push({
            id: `line-total-mismatch-${lineNum}`,
            category: 'Price & Currency',
            severity: 'Warning',
            code: 'LINE_TOTAL_DISCREPANCY',
            description: `Line ${lineNum}: Extracted line total (${item.line_total.toFixed(2)}) does not match ${item.quantity} × ${item.unit_price.toFixed(2)} (${expectedTotal.toFixed(2)}).`,
            affected_field: `items[${idx}].line_total`,
            item_index: idx,
            extracted_value: item.line_total.toFixed(2),
            verified_database_value: null,
            source_evidence: sourceEvidence,
            catalog_or_inventory_evidence: null,
            suggested_action: 'Check source document for unlisted taxes, freight, or discount adjustments.',
            requires_human_review: true,
            authority: 'Deterministic Rule',
          });
        }
      }

      if (Math.abs(diff) > 0.01) {
        const isMaterial = pct > 5 || (matched.selling_price === 0 && item.unit_price > 0);
        if (isMaterial) {
          hasNeedsReview = true;
        }
        notes.push(
          `Extracted price (${item.unit_price.toFixed(2)}) differs from catalog selling price (${matched.selling_price.toFixed(2)}) by ${diff >= 0 ? '+' : ''}${diff.toFixed(2)} (${pct}%). Catalog price may differ from negotiated customer pricing.`
        );
        issues.push({
          id: `price-mismatch-line-${lineNum}`,
          category: 'Price & Currency',
          severity: isMaterial ? 'Warning' : 'Informational',
          code: 'PRICE_MISMATCH',
          description: `Line ${lineNum} (${matched.sku}): Extracted unit price ${item.unit_price.toFixed(2)} differs from catalog price ${matched.selling_price.toFixed(2)} ${catalogCurrency} (${pct}% variance).`,
          affected_field: `items[${idx}].unit_price`,
          item_index: idx,
          extracted_value: `${item.unit_price.toFixed(2)} ${normalizedCurrency ?? ''}`.trim(),
          verified_database_value: `${matched.selling_price.toFixed(2)} ${catalogCurrency}`,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence: 'Catalog selling_price reference (may differ from negotiated contract rates)',
          suggested_action:
            'Confirm whether the buyer is on a negotiated discount/contract rate; extracted price was preserved unchanged.',
          requires_human_review: isMaterial,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_unit_price: item.unit_price,
          extracted_line_total: item.line_total,
          extracted_currency: normalizedCurrency,
          catalog_unit_price: matched.selling_price,
          catalog_currency: catalogCurrency,
          price_difference: diff,
          price_difference_percent: pct,
          status: 'Price Mismatch',
          notes,
          requires_human_review: isMaterial,
        });
        return;
      }

      lines.push({
        item_index: idx,
        extracted_unit_price: item.unit_price,
        extracted_line_total: item.line_total,
        extracted_currency: normalizedCurrency,
        catalog_unit_price: matched.selling_price,
        catalog_currency: catalogCurrency,
        price_difference: 0,
        price_difference_percent: 0,
        status: 'Aligned',
        notes,
        requires_human_review: false,
      });
    });

    if (!normalizedCurrency && catalogCurrenciesSet.size > 0) {
      hasNeedsReview = true;
      issues.push({
        id: 'currency-missing',
        category: 'Price & Currency',
        severity: 'Informational',
        code: 'CURRENCY_UNSPECIFIED_IN_SOURCE',
        description: `Order currency was not explicitly stated in source text. Matched catalog item(s) use ${Array.from(
          catalogCurrenciesSet
        ).join(', ')}.`,
        affected_field: 'currency',
        item_index: null,
        extracted_value: null,
        verified_database_value: Array.from(catalogCurrenciesSet).join(', '),
        source_evidence: null,
        catalog_or_inventory_evidence: 'Catalog product currency metadata',
        suggested_action: 'Confirm order currency before order creation.',
        requires_human_review: false,
        authority: 'Deterministic Rule',
      });
    }

    return {
      result: {
        status: hasCurrencyMismatch
          ? 'Currency Mismatch'
          : hasNeedsReview
            ? 'Needs Review'
            : 'Aligned',
        extracted_currency: normalizedCurrency,
        catalog_currencies: Array.from(catalogCurrenciesSet),
        lines,
      },
      issues,
    };
  }
}

export const defaultPriceCurrencyValidationAgent = new PriceCurrencyValidationAgent();
