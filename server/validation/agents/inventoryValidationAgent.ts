import type { ExtractedDocumentLineItem } from '../../documents/types.ts';
import type {
  DbProductRecord,
  InventoryLineValidationResult,
  InventoryValidationResult,
  ProductLineValidationResult,
  ValidationIssue,
} from '../types.ts';

export class InventoryValidationAgent {
  readonly agentName = 'InventoryValidationAgent';

  run(params: {
    items: ExtractedDocumentLineItem[];
    productLines: ProductLineValidationResult[];
    organizationProducts: DbProductRecord[];
  }): {
    result: InventoryValidationResult;
    issues: ValidationIssue[];
  } {
    const productById = new Map(params.organizationProducts.map((p) => [p.id, p]));
    const issues: ValidationIssue[] = [];
    const lines: InventoryLineValidationResult[] = [];

    // Aggregate cumulative demand per matched product across all lines
    const cumulativeByProductId = new Map<string, number>();
    params.items.forEach((item, idx) => {
      const matched = params.productLines[idx]?.matched_product;
      if (!matched || item.quantity === null || item.quantity <= 0) return;
      cumulativeByProductId.set(
        matched.id,
        (cumulativeByProductId.get(matched.id) ?? 0) + item.quantity
      );
    });

    const reportedProductIssues = new Set<string>();
    let hasInsufficient = false;
    let hasLowStock = false;
    let hasCheckedAny = false;

    params.items.forEach((item, idx) => {
      const lineNum = idx + 1;
      const matched = params.productLines[idx]?.matched_product;
      const dbProd = matched ? productById.get(matched.id) ?? null : null;
      const sourceEvidence = `${item.page_number ? `Page ${item.page_number}: ` : ''}"${item.source_text}"`;

      if (!dbProd) {
        lines.push({
          item_index: idx,
          product_id: null,
          sku: item.sku,
          product_name: item.product_name,
          requested_quantity: item.quantity,
          cumulative_requested_for_product: null,
          stock_quantity: null,
          reserved_quantity: null,
          available_quantity: null,
          minimum_stock_level: null,
          availability_status: 'Unchecked (Unmatched Product)',
          reservation_performed: false,
          note: 'Inventory availability could not be checked because this product is not matched to a catalog record.',
        });
        return;
      }

      hasCheckedAny = true;
      const available = Math.max(0, dbProd.stock_quantity - dbProd.reserved_quantity);
      const requested = item.quantity;
      const cumulative = cumulativeByProductId.get(dbProd.id) ?? (requested ?? 0);

      if (requested === null || requested <= 0) {
        lines.push({
          item_index: idx,
          product_id: dbProd.id,
          sku: dbProd.sku,
          product_name: dbProd.name,
          requested_quantity: requested,
          cumulative_requested_for_product: cumulative || null,
          stock_quantity: dbProd.stock_quantity,
          reserved_quantity: dbProd.reserved_quantity,
          available_quantity: available,
          minimum_stock_level: dbProd.minimum_stock_level,
          availability_status:
            available <= dbProd.minimum_stock_level ? 'Low Stock' : 'Sufficient',
          reservation_performed: false,
          note: `Available stock: ${available} ${dbProd.unit} (${dbProd.stock_quantity} on hand, ${dbProd.reserved_quantity} reserved). Not reserved.`,
        });
        return;
      }

      if (cumulative > available) {
        hasInsufficient = true;
        const note = `Insufficient available stock: requested ${cumulative} ${dbProd.unit}${
          cumulative !== requested ? ` across duplicate lines (${requested} on this line)` : ''
        }, only ${available} ${dbProd.unit} available (${dbProd.stock_quantity} on hand, ${dbProd.reserved_quantity} reserved). Stock not reserved.`;

        if (!reportedProductIssues.has(`insuff:${dbProd.id}`)) {
          reportedProductIssues.add(`insuff:${dbProd.id}`);
          issues.push({
            id: `inventory-insufficient-${dbProd.sku}`,
            category: 'Inventory',
            severity: 'Critical',
            code: 'INSUFFICIENT_STOCK',
            description: `Line ${lineNum} (${dbProd.sku}): Requested ${cumulative} ${dbProd.unit}, but only ${available} ${dbProd.unit} are available (${dbProd.stock_quantity} on hand, ${dbProd.reserved_quantity} reserved).`,
            affected_field: `items[${idx}].quantity`,
            item_index: idx,
            extracted_value: `${cumulative} ${dbProd.unit}`,
            verified_database_value: `${available} available (${dbProd.stock_quantity} on hand / ${dbProd.reserved_quantity} reserved)`,
            source_evidence: sourceEvidence,
            catalog_or_inventory_evidence: `Live inventory check (no stock reserved or deducted)`,
            suggested_action: 'Coordinate backorder, partial fulfillment, or stock replenishment before order approval.',
            requires_human_review: true,
            authority: 'Deterministic Rule',
          });
        }

        lines.push({
          item_index: idx,
          product_id: dbProd.id,
          sku: dbProd.sku,
          product_name: dbProd.name,
          requested_quantity: requested,
          cumulative_requested_for_product: cumulative,
          stock_quantity: dbProd.stock_quantity,
          reserved_quantity: dbProd.reserved_quantity,
          available_quantity: available,
          minimum_stock_level: dbProd.minimum_stock_level,
          availability_status: 'Insufficient Stock',
          reservation_performed: false,
          note,
        });
        return;
      }

      const postOrderAvailable = available - cumulative;
      const isLow =
        available <= dbProd.minimum_stock_level ||
        (dbProd.minimum_stock_level > 0 && postOrderAvailable <= dbProd.minimum_stock_level);

      if (isLow) {
        hasLowStock = true;
        const note = `Low stock warning: ${available} ${dbProd.unit} available; fulfilling ${cumulative} leaves ${postOrderAvailable} ${dbProd.unit} (minimum threshold: ${dbProd.minimum_stock_level}). Availability check only — stock not reserved.`;

        if (!reportedProductIssues.has(`low:${dbProd.id}`)) {
          reportedProductIssues.add(`low:${dbProd.id}`);
          issues.push({
            id: `inventory-low-${dbProd.sku}`,
            category: 'Inventory',
            severity: 'Warning',
            code: 'LOW_STOCK_THRESHOLD',
            description: `Line ${lineNum} (${dbProd.sku}): Fulfilling ${cumulative} ${dbProd.unit} leaves ${postOrderAvailable} ${dbProd.unit}, at or below minimum stock level (${dbProd.minimum_stock_level}).`,
            affected_field: `items[${idx}].quantity`,
            item_index: idx,
            extracted_value: `${cumulative} ${dbProd.unit}`,
            verified_database_value: `${available} available · Min level ${dbProd.minimum_stock_level}`,
            source_evidence: sourceEvidence,
            catalog_or_inventory_evidence: 'Inventory threshold check (no stock reserved)',
            suggested_action: 'Review replenishment schedule alongside order approval.',
            requires_human_review: true,
            authority: 'Deterministic Rule',
          });
        }

        lines.push({
          item_index: idx,
          product_id: dbProd.id,
          sku: dbProd.sku,
          product_name: dbProd.name,
          requested_quantity: requested,
          cumulative_requested_for_product: cumulative,
          stock_quantity: dbProd.stock_quantity,
          reserved_quantity: dbProd.reserved_quantity,
          available_quantity: available,
          minimum_stock_level: dbProd.minimum_stock_level,
          availability_status: 'Low Stock',
          reservation_performed: false,
          note,
        });
        return;
      }

      lines.push({
        item_index: idx,
        product_id: dbProd.id,
        sku: dbProd.sku,
        product_name: dbProd.name,
        requested_quantity: requested,
        cumulative_requested_for_product: cumulative,
        stock_quantity: dbProd.stock_quantity,
        reserved_quantity: dbProd.reserved_quantity,
        available_quantity: available,
        minimum_stock_level: dbProd.minimum_stock_level,
        availability_status: 'Sufficient',
        reservation_performed: false,
        note: `Sufficient stock: ${available} ${dbProd.unit} available (${dbProd.stock_quantity} on hand, ${dbProd.reserved_quantity} reserved). Availability check only — not reserved.`,
      });
    });

    const overallStatus: InventoryValidationResult['status'] = !hasCheckedAny
      ? 'Unchecked'
      : hasInsufficient
        ? 'Insufficient Stock'
        : hasLowStock
          ? 'Low Stock Warning'
          : 'Sufficient';

    return {
      result: {
        status: overallStatus,
        reservation_performed: false,
        note: 'Inventory validation checks live available-to-promise stock (stock_quantity - reserved_quantity). No stock was reserved or deducted in Part 7.',
        lines,
      },
      issues,
    };
  }
}

export const defaultInventoryValidationAgent = new InventoryValidationAgent();
