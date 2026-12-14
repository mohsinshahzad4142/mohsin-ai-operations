export type OrderStatus =
  | 'Draft'
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled';

export type OrderSource = 'Manual' | 'Email' | 'PDF' | 'AI Agent' | 'API';

export type InventoryTransactionType =
  | 'Stock In'
  | 'Stock Out'
  | 'Adjustment'
  | 'Order Reservation'
  | 'Reservation Release';

export interface Customer {
  id: string;
  organization_id: string;
  customer_code: string;
  company_name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  billing_address: string | null;
  shipping_address: string | null;
  tax_number: string | null;
  notes: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateCustomerInput {
  customerCode: string;
  companyName: string;
  contactName?: string;
  email?: string;
  phone?: string;
  billingAddress?: string;
  shippingAddress?: string;
  taxNumber?: string;
  notes?: string;
}

export interface UpdateCustomerInput extends Partial<CreateCustomerInput> {
  isArchived?: boolean;
}

export interface CustomerOrderSummary {
  totalOrders: number;
  activeOrders: number;
  deliveredOrders: number;
  totalSpent: number;
  currency: string;
}

export interface CustomerDetailPayload {
  customer: Customer;
  summary: CustomerOrderSummary;
  orders: Order[];
}

export interface Product {
  id: string;
  organization_id: string;
  sku: string;
  name: string;
  description: string | null;
  category: string;
  unit: string;
  purchase_price: number;
  selling_price: number;
  currency: string;
  stock_quantity: number;
  reserved_quantity: number;
  minimum_stock_level: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CreateProductInput {
  sku: string;
  name: string;
  description?: string;
  category: string;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  currency: string;
  stockQuantity: number;
  minimumStockLevel: number;
  isActive?: boolean;
}

export interface UpdateProductInput {
  sku?: string;
  name?: string;
  description?: string;
  category?: string;
  unit?: string;
  purchasePrice?: number;
  sellingPrice?: number;
  currency?: string;
  minimumStockLevel?: number;
  isActive?: boolean;
}

export interface ProductDetailPayload {
  product: Product;
  transactions: InventoryTransaction[];
}

export interface InventoryTransaction {
  id: string;
  organization_id: string;
  product_id: string;
  order_id: string | null;
  transaction_type: InventoryTransactionType;
  quantity: number;
  previous_stock: number;
  new_stock: number;
  reason: string;
  created_by: string | null;
  created_at: string;
  product?: {
    id: string;
    sku: string;
    name: string;
    unit: string;
  } | null;
  order?: {
    id: string;
    order_number: string;
  } | null;
  actor?: {
    id: string;
    full_name: string | null;
    email: string | null;
  } | null;
}

export interface AdjustInventoryInput {
  productId: string;
  transactionType: 'Stock In' | 'Adjustment';
  quantityDelta: number;
  reason: string;
}

export interface OrderCustomerRef {
  id: string;
  customer_code: string;
  company_name: string;
  contact_name: string | null;
  email: string | null;
  phone?: string | null;
  billing_address?: string | null;
  shipping_address?: string | null;
  tax_number?: string | null;
}

export interface Order {
  id: string;
  organization_id: string;
  customer_id: string;
  order_number: string;
  order_date: string;
  expected_delivery_date: string | null;
  status: OrderStatus;
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  currency: string;
  notes: string | null;
  source: OrderSource;
  stock_reserved: boolean;
  stock_deducted: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  customer?: OrderCustomerRef | null;
  item_count?: number;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name_snapshot: string;
  sku_snapshot: string;
  quantity: number;
  unit_price: number;
  discount: number;
  line_total: number;
  created_at: string;
  product?: {
    id: string;
    sku: string;
    name: string;
    unit: string;
    stock_quantity: number;
    reserved_quantity: number;
    is_active: boolean;
  } | null;
}

export interface OrderDetailPayload {
  order: Order;
  customer: OrderCustomerRef | null;
  items: OrderItem[];
  transactions: InventoryTransaction[];
}

export interface OrderLineItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
}

export interface CreateOrderInput {
  customerId: string;
  status: 'Draft' | 'Pending';
  source: OrderSource;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  taxAmount: number;
  discountAmount: number;
  currency: string;
  notes?: string;
  items: OrderLineItemInput[];
}

export interface UpdateDraftOrderInput {
  customerId: string;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  taxAmount: number;
  discountAmount: number;
  notes?: string;
  items: OrderLineItemInput[];
}

export interface TransitionOrderInput {
  targetStatus: OrderStatus;
  reason?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
