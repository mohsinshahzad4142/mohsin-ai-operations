import { isValidUuid } from '../middleware/authMiddleware.ts';

export const ALLOWED_ORDER_STATUSES = new Set([
  'Draft',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
]);

export const ALLOWED_ORDER_SOURCES = new Set([
  'Manual',
  'Email',
  'PDF',
  'AI Agent',
  'API',
]);

export const ALLOWED_TRANSITION_MAP: Record<string, string[]> = {
  Draft: ['Pending', 'Cancelled'],
  Pending: ['Confirmed', 'Cancelled'],
  Confirmed: ['Processing', 'Cancelled'],
  Processing: ['Shipped', 'Cancelled'],
  Shipped: ['Delivered'],
  Delivered: [],
  Cancelled: [],
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function getParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export function parsePagination(query: Record<string, unknown>): {
  page: number;
  pageSize: number;
  from: number;
  to: number;
} {
  const rawPage = Number(query.page ?? 1);
  const rawSize = Number(query.pageSize ?? 20);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isInteger(rawSize) && rawSize >= 1 && rawSize <= 100 ? rawSize : 20;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return { page, pageSize, from, to };
}

export function sanitizeSearchFilter(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .slice(0, 80)
    .replace(/[,()%*_\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isMissingRelationError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  return Boolean(error.message && /does not exist|schema cache/i.test(error.message));
}

export function isUniqueViolationError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '23505' || Boolean(error.message && /duplicate key|unique/i.test(error.message));
}

export function normalizeOptionalText(raw: unknown, maxLen: number): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

export function validateCustomerCreateBody(body: Record<string, unknown>): {
  error?: string;
  data?: {
    customer_code: string;
    company_name: string;
    contact_name: string | null;
    email: string | null;
    phone: string | null;
    billing_address: string | null;
    shipping_address: string | null;
    tax_number: string | null;
    notes: string | null;
  };
} {
  const customerCode = typeof body.customerCode === 'string' ? body.customerCode.trim() : '';
  const companyName = typeof body.companyName === 'string' ? body.companyName.trim() : '';
  const emailRaw = typeof body.email === 'string' ? body.email.trim() : '';

  if (customerCode.length < 1 || customerCode.length > 40) {
    return { error: 'Customer code must be between 1 and 40 characters.' };
  }
  if (companyName.length < 2 || companyName.length > 150) {
    return { error: 'Company name must be between 2 and 150 characters.' };
  }
  if (emailRaw && !EMAIL_PATTERN.test(emailRaw)) {
    return { error: 'Please provide a valid email address.' };
  }

  return {
    data: {
      customer_code: customerCode,
      company_name: companyName,
      contact_name: normalizeOptionalText(body.contactName, 120),
      email: emailRaw || null,
      phone: normalizeOptionalText(body.phone, 50),
      billing_address: normalizeOptionalText(body.billingAddress, 400),
      shipping_address: normalizeOptionalText(body.shippingAddress, 400),
      tax_number: normalizeOptionalText(body.taxNumber, 80),
      notes: normalizeOptionalText(body.notes, 1000),
    },
  };
}

export function validateCustomerPatchBody(body: Record<string, unknown>): {
  error?: string;
  data?: Record<string, unknown>;
} {
  const patch: Record<string, unknown> = {};

  if (body.customerCode !== undefined) {
    const code = typeof body.customerCode === 'string' ? body.customerCode.trim() : '';
    if (code.length < 1 || code.length > 40) {
      return { error: 'Customer code must be between 1 and 40 characters.' };
    }
    patch.customer_code = code;
  }

  if (body.companyName !== undefined) {
    const company = typeof body.companyName === 'string' ? body.companyName.trim() : '';
    if (company.length < 2 || company.length > 150) {
      return { error: 'Company name must be between 2 and 150 characters.' };
    }
    patch.company_name = company;
  }

  if (body.email !== undefined) {
    const emailRaw = typeof body.email === 'string' ? body.email.trim() : '';
    if (emailRaw && !EMAIL_PATTERN.test(emailRaw)) {
      return { error: 'Please provide a valid email address.' };
    }
    patch.email = emailRaw || null;
  }

  if (body.contactName !== undefined) patch.contact_name = normalizeOptionalText(body.contactName, 120);
  if (body.phone !== undefined) patch.phone = normalizeOptionalText(body.phone, 50);
  if (body.billingAddress !== undefined) patch.billing_address = normalizeOptionalText(body.billingAddress, 400);
  if (body.shippingAddress !== undefined) patch.shipping_address = normalizeOptionalText(body.shippingAddress, 400);
  if (body.taxNumber !== undefined) patch.tax_number = normalizeOptionalText(body.taxNumber, 80);
  if (body.notes !== undefined) patch.notes = normalizeOptionalText(body.notes, 1000);
  if (body.isArchived !== undefined) {
    if (typeof body.isArchived !== 'boolean') {
      return { error: 'isArchived must be a boolean.' };
    }
    patch.is_archived = body.isArchived;
  }

  if (Object.keys(patch).length === 0) {
    return { error: 'No valid customer fields provided to update.' };
  }

  return { data: patch };
}

export function validateProductCreateBody(body: Record<string, unknown>): {
  error?: string;
  data?: {
    sku: string;
    name: string;
    description: string | null;
    category: string;
    unit: string;
    purchase_price: number;
    selling_price: number;
    currency: string;
    initial_stock: number;
    minimum_stock_level: number;
    is_active: boolean;
  };
} {
  const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 80) : 'General';
  const unit = typeof body.unit === 'string' && body.unit.trim() ? body.unit.trim().slice(0, 30) : 'unit';
  const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : 'USD';
  const purchasePrice = Number(body.purchasePrice ?? 0);
  const sellingPrice = Number(body.sellingPrice ?? 0);
  const stockQuantity = Number(body.stockQuantity ?? 0);
  const minimumStockLevel = Number(body.minimumStockLevel ?? 0);
  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  if (sku.length < 1 || sku.length > 60) {
    return { error: 'SKU must be between 1 and 60 characters.' };
  }
  if (name.length < 2 || name.length > 150) {
    return { error: 'Product name must be between 2 and 150 characters.' };
  }
  if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
    return { error: 'Purchase price cannot be negative.' };
  }
  if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
    return { error: 'Selling price cannot be negative.' };
  }
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
    return { error: 'Initial stock quantity must be a non-negative integer.' };
  }
  if (!Number.isInteger(minimumStockLevel) || minimumStockLevel < 0) {
    return { error: 'Minimum stock level must be a non-negative integer.' };
  }
  if (!CURRENCY_PATTERN.test(currency)) {
    return { error: 'Currency must be a valid 3-letter ISO code (e.g., USD).' };
  }

  return {
    data: {
      sku,
      name,
      description: normalizeOptionalText(body.description, 1000),
      category,
      unit,
      purchase_price: Math.round(purchasePrice * 100) / 100,
      selling_price: Math.round(sellingPrice * 100) / 100,
      currency,
      initial_stock: stockQuantity,
      minimum_stock_level: minimumStockLevel,
      is_active: isActive,
    },
  };
}

export function validateProductPatchBody(body: Record<string, unknown>): {
  error?: string;
  data?: Record<string, unknown>;
} {
  if (body.stockQuantity !== undefined || body.stock_quantity !== undefined) {
    return {
      error: 'Direct stock updates are not allowed on product records. Use the Inventory adjustment workflow instead.',
    };
  }

  const patch: Record<string, unknown> = {};

  if (body.sku !== undefined) {
    const sku = typeof body.sku === 'string' ? body.sku.trim() : '';
    if (sku.length < 1 || sku.length > 60) {
      return { error: 'SKU must be between 1 and 60 characters.' };
    }
    patch.sku = sku;
  }

  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 150) {
      return { error: 'Product name must be between 2 and 150 characters.' };
    }
    patch.name = name;
  }

  if (body.description !== undefined) patch.description = normalizeOptionalText(body.description, 1000);

  if (body.category !== undefined) {
    const cat = typeof body.category === 'string' ? body.category.trim().slice(0, 80) : '';
    if (!cat) return { error: 'Category cannot be empty.' };
    patch.category = cat;
  }

  if (body.unit !== undefined) {
    const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 30) : '';
    if (!unit) return { error: 'Unit cannot be empty.' };
    patch.unit = unit;
  }

  if (body.purchasePrice !== undefined) {
    const val = Number(body.purchasePrice);
    if (!Number.isFinite(val) || val < 0) return { error: 'Purchase price cannot be negative.' };
    patch.purchase_price = Math.round(val * 100) / 100;
  }

  if (body.sellingPrice !== undefined) {
    const val = Number(body.sellingPrice);
    if (!Number.isFinite(val) || val < 0) return { error: 'Selling price cannot be negative.' };
    patch.selling_price = Math.round(val * 100) / 100;
  }

  if (body.currency !== undefined) {
    const currency = typeof body.currency === 'string' ? body.currency.trim().toUpperCase() : '';
    if (!CURRENCY_PATTERN.test(currency)) return { error: 'Currency must be a valid 3-letter ISO code.' };
    patch.currency = currency;
  }

  if (body.minimumStockLevel !== undefined) {
    const min = Number(body.minimumStockLevel);
    if (!Number.isInteger(min) || min < 0) return { error: 'Minimum stock level must be a non-negative integer.' };
    patch.minimum_stock_level = min;
  }

  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') return { error: 'isActive must be a boolean.' };
    patch.is_active = body.isActive;
  }

  if (Object.keys(patch).length === 0) {
    return { error: 'No valid product fields provided to update.' };
  }

  return { data: patch };
}

export function validateInventoryAdjustmentBody(body: Record<string, unknown>): {
  error?: string;
  data?: {
    productId: string;
    transactionType: 'Stock In' | 'Adjustment';
    quantityDelta: number;
    reason: string;
  };
} {
  const productId = typeof body.productId === 'string' ? body.productId.trim() : '';
  const transactionType = body.transactionType;
  const quantityDelta = Number(body.quantityDelta);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

  if (!isValidUuid(productId)) {
    return { error: 'Valid productId is required.' };
  }
  if (transactionType !== 'Stock In' && transactionType !== 'Adjustment') {
    return { error: 'Transaction type must be Stock In or Adjustment.' };
  }
  if (!Number.isInteger(quantityDelta) || quantityDelta === 0) {
    return { error: 'Quantity delta must be a non-zero integer.' };
  }
  if (transactionType === 'Stock In' && quantityDelta <= 0) {
    return { error: 'Stock In quantity must be greater than zero.' };
  }
  if (reason.length < 3 || reason.length > 300) {
    return { error: 'Reason must be between 3 and 300 characters.' };
  }

  return {
    data: {
      productId,
      transactionType,
      quantityDelta,
      reason,
    },
  };
}

export function validateOrderItemsArray(rawItems: unknown): {
  error?: string;
  items?: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
    discount: number;
  }>;
} {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: 'An order must contain at least one line item.' };
  }
  if (rawItems.length > 100) {
    return { error: 'An order cannot exceed 100 line items.' };
  }

  const normalized: Array<{
    productId: string;
    quantity: number;
    unitPrice: number;
    discount: number;
  }> = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const raw = (rawItems[i] ?? {}) as Record<string, unknown>;
    const productId = typeof raw.productId === 'string' ? raw.productId.trim() : '';
    const quantity = Number(raw.quantity);
    const unitPrice = Number(raw.unitPrice);
    const discount = Number(raw.discount ?? 0);

    if (!isValidUuid(productId)) {
      return { error: `Line ${i + 1}: invalid productId.` };
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return { error: `Line ${i + 1}: quantity must be a positive integer.` };
    }
    if (!Number.isFinite(unitPrice) || unitPrice < 0) {
      return { error: `Line ${i + 1}: unit price cannot be negative.` };
    }
    const gross = quantity * unitPrice;
    if (!Number.isFinite(discount) || discount < 0 || discount > gross) {
      return { error: `Line ${i + 1}: discount must be between 0 and the line gross total.` };
    }

    normalized.push({
      productId,
      quantity,
      unitPrice: Math.round(unitPrice * 100) / 100,
      discount: Math.round(discount * 100) / 100,
    });
  }

  return { items: normalized };
}

export function validateOrderPayloadBody(
  body: Record<string, unknown>,
  options: { requireStatusAndSource: boolean }
): {
  error?: string;
  data?: {
    customerId: string;
    status: 'Draft' | 'Pending';
    source: string;
    orderDate: string;
    expectedDeliveryDate: string | null;
    taxAmount: number;
    discountAmount: number;
    currency: string;
    notes: string | null;
    items: Array<{
      productId: string;
      quantity: number;
      unitPrice: number;
      discount: number;
    }>;
  };
} {
  const customerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
  if (!isValidUuid(customerId)) {
    return { error: 'Valid customerId is required.' };
  }

  const statusRaw = typeof body.status === 'string' ? body.status : 'Draft';
  if (options.requireStatusAndSource && statusRaw !== 'Draft' && statusRaw !== 'Pending') {
    return { error: 'New orders can only be created as Draft or Pending.' };
  }

  const sourceRaw = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'Manual';
  if (options.requireStatusAndSource && !ALLOWED_ORDER_SOURCES.has(sourceRaw)) {
    return { error: 'Invalid order source.' };
  }

  const orderDate =
    typeof body.orderDate === 'string' && body.orderDate.trim()
      ? body.orderDate.trim()
      : new Date().toISOString().slice(0, 10);
  if (!DATE_PATTERN.test(orderDate)) {
    return { error: 'Order date must be in YYYY-MM-DD format.' };
  }

  let expectedDeliveryDate: string | null = null;
  if (typeof body.expectedDeliveryDate === 'string' && body.expectedDeliveryDate.trim()) {
    const trimmed = body.expectedDeliveryDate.trim();
    if (!DATE_PATTERN.test(trimmed)) {
      return { error: 'Expected delivery date must be in YYYY-MM-DD format.' };
    }
    if (trimmed < orderDate) {
      return { error: 'Expected delivery date cannot be earlier than order date.' };
    }
    expectedDeliveryDate = trimmed;
  }

  const taxAmount = Number(body.taxAmount ?? 0);
  const discountAmount = Number(body.discountAmount ?? 0);
  if (!Number.isFinite(taxAmount) || taxAmount < 0) {
    return { error: 'Tax amount cannot be negative.' };
  }
  if (!Number.isFinite(discountAmount) || discountAmount < 0) {
    return { error: 'Order discount amount cannot be negative.' };
  }

  const currency =
    typeof body.currency === 'string' && body.currency.trim()
      ? body.currency.trim().toUpperCase()
      : 'USD';
  if (!CURRENCY_PATTERN.test(currency)) {
    return { error: 'Currency must be a valid 3-letter ISO code.' };
  }

  const itemValidation = validateOrderItemsArray(body.items);
  if (itemValidation.error || !itemValidation.items) {
    return { error: itemValidation.error ?? 'Invalid order items.' };
  }

  const subtotal = itemValidation.items.reduce(
    (sum, item) => sum + (item.quantity * item.unitPrice - item.discount),
    0
  );
  if (discountAmount > Math.round(subtotal * 100) / 100) {
    return { error: 'Order-level discount cannot exceed order subtotal.' };
  }

  return {
    data: {
      customerId,
      status: statusRaw === 'Pending' ? 'Pending' : 'Draft',
      source: sourceRaw,
      orderDate,
      expectedDeliveryDate,
      taxAmount: Math.round(taxAmount * 100) / 100,
      discountAmount: Math.round(discountAmount * 100) / 100,
      currency,
      notes: normalizeOptionalText(body.notes, 2000),
      items: itemValidation.items,
    },
  };
}
