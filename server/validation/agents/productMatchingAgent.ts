import type { ExtractedDocumentLineItem } from '../../documents/types.ts';
import type {
  DbProductRecord,
  ProductLineValidationResult,
  ProductMatchCandidate,
  ProductValidationSummary,
  ValidationIssue,
} from '../types.ts';

function normalizeText(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toProductCandidate(product: DbProductRecord, reason: string): ProductMatchCandidate {
  const available = Math.max(0, product.stock_quantity - product.reserved_quantity);
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    unit: product.unit,
    selling_price: product.selling_price,
    currency: product.currency,
    stock_quantity: product.stock_quantity,
    reserved_quantity: product.reserved_quantity,
    available_quantity: available,
    is_active: product.is_active,
    match_reason: reason,
  };
}

function buildSuggestions(
  item: ExtractedDocumentLineItem,
  products: DbProductRecord[]
): ProductMatchCandidate[] {
  const skuNorm = (item.sku ?? '').trim().toLowerCase();
  const nameNorm = normalizeText(item.product_name);
  const nameWords = new Set(nameNorm.split(' ').filter((w) => w.length >= 3));

  const scored: Array<{ product: DbProductRecord; score: number; reason: string }> = [];

  for (const prod of products) {
    let score = 0;
    const reasons: string[] = [];
    const pSkuNorm = prod.sku.trim().toLowerCase();
    const pNameNorm = normalizeText(prod.name);

    if (skuNorm && (pSkuNorm.includes(skuNorm) || skuNorm.includes(pSkuNorm))) {
      score += 4;
      reasons.push(`Similar SKU (${prod.sku})`);
    }
    if (nameNorm && pNameNorm) {
      if (pNameNorm.includes(nameNorm) || nameNorm.includes(pNameNorm)) {
        score += 3;
        reasons.push('Partial product name match');
      } else if (nameWords.size > 0) {
        const pWords = pNameNorm.split(' ').filter((w) => w.length >= 3);
        const overlap = pWords.filter((w) => nameWords.has(w)).length;
        if (overlap > 0) {
          score += overlap;
          reasons.push(`${overlap} shared product keyword(s)`);
        }
      }
    }

    if (score > 0) {
      scored.push({
        product: prod,
        score,
        reason: reasons.join('; '),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((s) => toProductCandidate(s.product, s.reason));
}

export class ProductMatchingAgent {
  readonly agentName = 'ProductMatchingAgent';

  run(params: {
    items: ExtractedDocumentLineItem[];
    organizationProducts: DbProductRecord[];
  }): {
    summary: ProductValidationSummary;
    issues: ValidationIssue[];
  } {
    const products = params.organizationProducts;
    const lines: ProductLineValidationResult[] = [];
    const issues: ValidationIssue[] = [];

    params.items.forEach((item, idx) => {
      const lineNum = idx + 1;
      const sourceEvidence = `${item.page_number ? `Page ${item.page_number}: ` : ''}"${item.source_text}"`;
      const extractedSku = item.sku?.trim() || null;
      const extractedName = item.product_name?.trim() || null;

      // Case 1: SKU present -> check exact case-insensitive catalog SKU
      if (extractedSku) {
        const skuLower = extractedSku.toLowerCase();
        const exactSkuProduct = products.find((p) => p.sku.trim().toLowerCase() === skuLower);

        if (exactSkuProduct) {
          const matched = toProductCandidate(exactSkuProduct, 'Exact catalog SKU match');
          if (!exactSkuProduct.is_active) {
            issues.push({
              id: `product-inactive-line-${lineNum}`,
              category: 'Product & SKU',
              severity: 'Critical',
              code: 'PRODUCT_INACTIVE',
              description: `Line ${lineNum}: SKU "${exactSkuProduct.sku}" (${exactSkuProduct.name}) is inactive/archived in the catalog.`,
              affected_field: `items[${idx}].sku`,
              item_index: idx,
              extracted_value: extractedSku,
              verified_database_value: `${exactSkuProduct.sku} · ${exactSkuProduct.name} [Inactive]`,
              source_evidence: sourceEvidence,
              catalog_or_inventory_evidence: 'Product is_active = false',
              suggested_action: 'Confirm an active replacement SKU or reactivate the catalog product before ordering.',
              requires_human_review: true,
              authority: 'Deterministic Rule',
            });

            lines.push({
              item_index: idx,
              extracted_product_name: extractedName,
              extracted_sku: extractedSku,
              source_text: item.source_text,
              page_number: item.page_number,
              status: 'Inactive Product',
              matched_product: matched,
              suggested_matches: buildSuggestions(item, products.filter((p) => p.is_active && p.id !== exactSkuProduct.id)),
              requires_human_review: true,
            });
            return;
          }

          lines.push({
            item_index: idx,
            extracted_product_name: extractedName,
            extracted_sku: extractedSku,
            source_text: item.source_text,
            page_number: item.page_number,
            status: 'Exact SKU Match',
            matched_product: matched,
            suggested_matches: [],
            requires_human_review: false,
          });
          return;
        }

        // Unknown SKU -> NEVER replace with a guessed product!
        const suggestions = buildSuggestions(item, products);
        issues.push({
          id: `product-unknown-sku-line-${lineNum}`,
          category: 'Product & SKU',
          severity: 'Critical',
          code: 'UNKNOWN_SKU',
          description: `Line ${lineNum}: Extracted SKU "${extractedSku}" does not exist in the organization product catalog.`,
          affected_field: `items[${idx}].sku`,
          item_index: idx,
          extracted_value: extractedSku,
          verified_database_value: null,
          source_evidence: sourceEvidence,
          catalog_or_inventory_evidence:
            suggestions.length > 0
              ? `${suggestions.length} possible catalog suggestion(s) available for human review`
              : `No matching SKU in ${products.length} catalog product(s)`,
          suggested_action:
            suggestions.length > 0
              ? 'Review suggested catalog SKUs manually or add the missing product to the catalog.'
              : 'Verify the SKU on the source document or create the product in Products & Inventory.',
          requires_human_review: true,
          authority: 'Deterministic Rule',
        });

        lines.push({
          item_index: idx,
          extracted_product_name: extractedName,
          extracted_sku: extractedSku,
          source_text: item.source_text,
          page_number: item.page_number,
          status: 'Unknown SKU',
          matched_product: null,
          suggested_matches: suggestions,
          requires_human_review: true,
        });
        return;
      }

      // Case 2: No SKU extracted -> check exact normalized product name
      const nameNorm = normalizeText(extractedName);
      if (nameNorm) {
        const exactNameMatches = products.filter((p) => normalizeText(p.name) === nameNorm);

        if (exactNameMatches.length === 1) {
          const matchedProd = exactNameMatches[0];
          const matched = toProductCandidate(matchedProd, 'Exact catalog product name match (SKU absent on source)');

          if (!matchedProd.is_active) {
            issues.push({
              id: `product-inactive-name-line-${lineNum}`,
              category: 'Product & SKU',
              severity: 'Critical',
              code: 'PRODUCT_INACTIVE',
              description: `Line ${lineNum}: Product "${matchedProd.name}" (${matchedProd.sku}) is inactive in the catalog.`,
              affected_field: `items[${idx}].product_name`,
              item_index: idx,
              extracted_value: extractedName,
              verified_database_value: `${matchedProd.sku} · ${matchedProd.name} [Inactive]`,
              source_evidence: sourceEvidence,
              catalog_or_inventory_evidence: 'Product is_active = false',
              suggested_action: 'Select an active product SKU manually.',
              requires_human_review: true,
              authority: 'Deterministic Rule',
            });

            lines.push({
              item_index: idx,
              extracted_product_name: extractedName,
              extracted_sku: null,
              source_text: item.source_text,
              page_number: item.page_number,
              status: 'Inactive Product',
              matched_product: matched,
              suggested_matches: [],
              requires_human_review: true,
            });
            return;
          }

          issues.push({
            id: `product-name-only-line-${lineNum}`,
            category: 'Product & SKU',
            severity: 'Warning',
            code: 'SKU_MISSING_MATCHED_BY_NAME',
            description: `Line ${lineNum}: Source document omitted SKU; matched "${matchedProd.sku}" by exact product name "${matchedProd.name}". Confirm SKU before ordering.`,
            affected_field: `items[${idx}].sku`,
            item_index: idx,
            extracted_value: extractedName,
            verified_database_value: `${matchedProd.sku} · ${matchedProd.name}`,
            source_evidence: sourceEvidence,
            catalog_or_inventory_evidence: `Single active catalog product matched exact normalized name`,
            suggested_action: `Verify that catalog SKU "${matchedProd.sku}" matches the buyer's requested item.`,
            requires_human_review: true,
            authority: 'Deterministic Rule',
          });

          lines.push({
            item_index: idx,
            extracted_product_name: extractedName,
            extracted_sku: null,
            source_text: item.source_text,
            page_number: item.page_number,
            status: 'Exact Name Match',
            matched_product: matched,
            suggested_matches: [],
            requires_human_review: true,
          });
          return;
        }

        if (exactNameMatches.length > 1) {
          const candidates = exactNameMatches.map((p) =>
            toProductCandidate(p, 'Duplicate catalog product name')
          );
          issues.push({
            id: `product-ambiguous-line-${lineNum}`,
            category: 'Product & SKU',
            severity: 'Critical',
            code: 'PRODUCT_AMBIGUOUS',
            description: `Line ${lineNum}: Multiple catalog products (${candidates.length}) matched "${extractedName}".`,
            affected_field: `items[${idx}].product_name`,
            item_index: idx,
            extracted_value: extractedName,
            verified_database_value: candidates.map((c) => c.sku).join(', '),
            source_evidence: sourceEvidence,
            catalog_or_inventory_evidence: `${candidates.length} ambiguous matches`,
            suggested_action: 'Specify the exact SKU manually during review.',
            requires_human_review: true,
            authority: 'Deterministic Rule',
          });

          lines.push({
            item_index: idx,
            extracted_product_name: extractedName,
            extracted_sku: null,
            source_text: item.source_text,
            page_number: item.page_number,
            status: 'Ambiguous Match',
            matched_product: null,
            suggested_matches: candidates,
            requires_human_review: true,
          });
          return;
        }
      }

      // Case 3: Missing SKU and no exact name match
      const suggestions = buildSuggestions(item, products);
      issues.push({
        id: `product-missing-ref-line-${lineNum}`,
        category: 'Product & SKU',
        severity: 'Critical',
        code: 'MISSING_PRODUCT_MATCH',
        description: `Line ${lineNum}: Missing SKU and no exact catalog match for "${extractedName ?? item.source_text}".`,
        affected_field: `items[${idx}]`,
        item_index: idx,
        extracted_value: extractedName ?? item.source_text,
        verified_database_value: null,
        source_evidence: sourceEvidence,
        catalog_or_inventory_evidence:
          suggestions.length > 0
            ? `${suggestions.length} possible catalog suggestion(s) found`
            : `No catalog matches across ${products.length} products`,
        suggested_action: 'Select the correct catalog SKU manually or add the item to Products & Inventory.',
        requires_human_review: true,
        authority: 'Deterministic Rule',
      });

      lines.push({
        item_index: idx,
        extracted_product_name: extractedName,
        extracted_sku: null,
        source_text: item.source_text,
        page_number: item.page_number,
        status: 'Missing Reference',
        matched_product: null,
        suggested_matches: suggestions,
        requires_human_review: true,
      });
    });

    const matchedCount = lines.filter(
      (l) => l.status === 'Exact SKU Match' || l.status === 'Exact Name Match'
    ).length;
    const flaggedCount = lines.length - matchedCount;

    const status: ProductValidationSummary['status'] =
      lines.length === 0
        ? 'Unmatched'
        : matchedCount === lines.length && lines.every((l) => !l.requires_human_review)
          ? 'All Matched'
          : matchedCount > 0
            ? 'Partial / Needs Review'
            : 'Unmatched';

    return {
      summary: {
        status,
        total_lines: lines.length,
        matched_count: matchedCount,
        unmatched_or_flagged_count: flaggedCount,
        lines,
      },
      issues,
    };
  }
}

export const defaultProductMatchingAgent = new ProductMatchingAgent();
