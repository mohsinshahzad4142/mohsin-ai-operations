import type {
  CreateCustomerInput,
  CreateOrderInput,
  CreateProductInput,
  OrderLineItemInput,
  OrderStatus,
} from '../types';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  Draft: ['Pending', 'Cancelled'],
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Processing', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

export const ORDER_STATUS_SEQUENCE: OrderStatus[] = [
  'Draft',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
];

export const COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'AED'] as const;
export const COMMON_UNITS = ['unit', 'case', 'box', 'pallet', 'kg', 'liter', 'pack'] as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

export function isValidEmailFormat(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  return EMAIL_PATTERN.test(trimmed);
}

export function isValidCurrencyCode(value: string): boolean {
  return CURRENCY_PATTERN.test(value.trim().toUpperCase());
}

export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeOrderLineTotal(item: Pick<OrderLineItemInput, 'quantity' | 'unitPrice' | 'discount'>): number {
  const gross = item.quantity * item.unitPrice;
  return roundCurrency(Math.max(0, gross - item.discount));
}

export function computeOrderTotals(params: {
  items: Array<Pick<OrderLineItemInput, 'quantity' | 'unitPrice' | 'discount'>>;
  taxAmount: number;
  discountAmount: number;
}): {
  subtotal: number;
  totalAmount: number;
} {
  const subtotal = roundCurrency(
    params.items.reduce((sum, item) => sum + computeOrderLineTotal(item), 0)
  );
  const totalAmount = roundCurrency(
    Math.max(0, subtotal - params.discountAmount + params.taxAmount)
  );
  return { subtotal, totalAmount };
}

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function validateCustomerInput(input: CreateCustomerInput): string | null {
  const code = input.customerCode.trim();
  const company = input.companyName.trim();
  if (code.length < 1 || code.length > 40) {
    return 'Customer code must be between 1 and 40 characters.';
  }
  if (company.length < 2 || company.length > 150) {
    return 'Company name must be between 2 and 150 characters.';
  }
  if (input.email && !isValidEmailFormat(input.email)) {
    return 'Please enter a valid customer email address.';
  }
  return null;
}

export function validateProductInput(
  input: Omit<CreateProductInput, 'stockQuantity'> & { stockQuantity?: number }
): string | null {
  const sku = input.sku.trim();
  const name = input.name.trim();
  if (sku.length < 1 || sku.length > 60) {
    return 'SKU must be between 1 and 60 characters.';
  }
  if (name.length < 2 || name.length > 150) {
    return 'Product name must be between 2 and 150 characters.';
  }
  if (!Number.isFinite(input.purchasePrice) || input.purchasePrice < 0) {
    return 'Purchase price cannot be negative.';
  }
  if (!Number.isFinite(input.sellingPrice) || input.sellingPrice < 0) {
    return 'Selling price cannot be negative.';
  }
  if (input.stockQuantity !== undefined && (!Number.isInteger(input.stockQuantity) || input.stockQuantity < 0)) {
    return 'Stock quantity must be a non-negative whole number.';
  }
  if (!Number.isInteger(input.minimumStockLevel) || input.minimumStockLevel < 0) {
    return 'Minimum stock level must be a non-negative whole number.';
  }
  if (!isValidCurrencyCode(input.currency)) {
    return 'Currency must be a valid 3-letter ISO code (e.g., USD).';
  }
  return null;
}

export function validateOrderDraftOrSubmit(input: Omit<CreateOrderInput, 'status' | 'source'>): string | null {
  if (!input.customerId.trim()) {
    return 'Please select a customer for this order.';
  }
  if (!input.orderDate) {
    return 'Order date is required.';
  }
  if (input.expectedDeliveryDate && input.expectedDeliveryDate < input.orderDate) {
    return 'Expected delivery date cannot be earlier than the order date.';
  }
  if (!isValidCurrencyCode(input.currency)) {
    return 'Order currency must be a valid 3-letter ISO code.';
  }
  if (!Number.isFinite(input.taxAmount) || input.taxAmount < 0) {
    return 'Tax amount cannot be negative.';
  }
  if (!Number.isFinite(input.discountAmount) || input.discountAmount < 0) {
    return 'Order discount cannot be negative.';
  }
  if (!input.items.length) {
    return 'Add at least one product line item to the order.';
  }

  let subtotal = 0;
  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i];
    const rowLabel = `Line ${i + 1}`;
    if (!item.productId) {
      return `${rowLabel}: select a product.`;
    }
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      return `${rowLabel}: quantity must be greater than zero.`;
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      return `${rowLabel}: unit price cannot be negative.`;
    }
    const gross = item.quantity * item.unitPrice;
    if (!Number.isFinite(item.discount) || item.discount < 0 || item.discount > gross) {
      return `${rowLabel}: line discount must be between 0 and the line gross total.`;
    }
    subtotal += gross - item.discount;
  }

  if (input.discountAmount > roundCurrency(subtotal)) {
    return 'Order-level discount cannot exceed the order subtotal.';
  }

  return null;
}

export function formatMoney(amount: number, currency: string = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${currency || 'USD'} ${amount.toFixed(2)}`;
  }
}

export function formatShortDate(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '—';
  const parsed = new Date(isoOrDate.length === 10 ? `${isoOrDate}T00:00:00Z` : isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: isoOrDate.length === 10 ? 'UTC' : undefined,
  }).format(parsed);
}
