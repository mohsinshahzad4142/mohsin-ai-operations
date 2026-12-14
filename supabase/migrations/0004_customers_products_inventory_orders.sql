-- Part 4 Migration 0004: Customers, Products, Orders, Order Items & Inventory Transactions

-- 1. Customers (organization-scoped)
CREATE TABLE IF NOT EXISTS public.customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_code TEXT NOT NULL CHECK (char_length(trim(customer_code)) BETWEEN 1 AND 40),
  company_name TEXT NOT NULL CHECK (char_length(trim(company_name)) BETWEEN 2 AND 150),
  contact_name TEXT,
  email TEXT CHECK (email IS NULL OR email = '' OR email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  phone TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  tax_number TEXT,
  notes TEXT,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_org_code
  ON public.customers (organization_id, lower(customer_code));
CREATE INDEX IF NOT EXISTS idx_customers_org_id
  ON public.customers (organization_id);
CREATE INDEX IF NOT EXISTS idx_customers_org_company
  ON public.customers (organization_id, lower(company_name));

DROP TRIGGER IF EXISTS trg_customers_updated_at ON public.customers;
CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Products (organization-scoped catalog & inventory snapshot)
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL CHECK (char_length(trim(sku)) BETWEEN 1 AND 60),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 150),
  description TEXT,
  category TEXT NOT NULL DEFAULT 'General',
  unit TEXT NOT NULL DEFAULT 'unit',
  purchase_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
  selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  minimum_stock_level INTEGER NOT NULL DEFAULT 0 CHECK (minimum_stock_level >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT chk_products_reserved_lte_stock CHECK (reserved_quantity <= stock_quantity)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_org_sku
  ON public.products (organization_id, lower(sku));
CREATE INDEX IF NOT EXISTS idx_products_org_id
  ON public.products (organization_id);
CREATE INDEX IF NOT EXISTS idx_products_org_category
  ON public.products (organization_id, category);

DROP TRIGGER IF EXISTS trg_products_updated_at ON public.products;
CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Concurrency-safe order number sequence table per organization
CREATE TABLE IF NOT EXISTS public.organization_order_counters (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  last_sequence INTEGER NOT NULL DEFAULT 0 CHECK (last_sequence >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

-- 4. Orders (organization-scoped, linked to same-org customer)
CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  order_number TEXT NOT NULL,
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_delivery_date DATE,
  status TEXT NOT NULL DEFAULT 'Draft' CHECK (
    status IN ('Draft', 'Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled')
  ),
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'Manual' CHECK (
    source IN ('Manual', 'Email', 'PDF', 'AI Agent', 'API')
  ),
  stock_reserved BOOLEAN NOT NULL DEFAULT false,
  stock_deducted BOOLEAN NOT NULL DEFAULT false,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_org_order_number
  ON public.orders (organization_id, order_number);
CREATE INDEX IF NOT EXISTS idx_orders_org_created
  ON public.orders (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_org_status
  ON public.orders (organization_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id
  ON public.orders (customer_id);

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Cross-organization referential guard on orders -> customers
CREATE OR REPLACE FUNCTION public.validate_order_customer_org()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_customer_org UUID;
BEGIN
  SELECT organization_id INTO v_customer_org
  FROM public.customers
  WHERE id = NEW.customer_id;

  IF v_customer_org IS NULL OR v_customer_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Customer does not belong to the specified organization.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_customer_org_guard ON public.orders;
CREATE TRIGGER trg_orders_customer_org_guard
  BEFORE INSERT OR UPDATE OF customer_id, organization_id ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_order_customer_org();

-- 5. Order Items (line items with immutable product name & SKU snapshots)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_name_snapshot TEXT NOT NULL,
  sku_snapshot TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id
  ON public.order_items (product_id);

-- Cross-organization referential guard on order_items -> orders & products
CREATE OR REPLACE FUNCTION public.validate_order_item_org()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_order_org UUID;
  v_product_org UUID;
BEGIN
  SELECT organization_id INTO v_order_org FROM public.orders WHERE id = NEW.order_id;
  SELECT organization_id INTO v_product_org FROM public.products WHERE id = NEW.product_id;

  IF v_order_org IS NULL OR v_product_org IS NULL OR v_order_org <> v_product_org THEN
    RAISE EXCEPTION 'Order item product must belong to the same organization as the order.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_order_items_org_guard ON public.order_items;
CREATE TRIGGER trg_order_items_org_guard
  BEFORE INSERT OR UPDATE OF order_id, product_id ON public.order_items
  FOR EACH ROW
  EXECUTE FUNCTION public.validate_order_item_org();

-- 6. Inventory Transactions (immutable stock movement ledger)
CREATE TABLE IF NOT EXISTS public.inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'Stock In',
      'Stock Out',
      'Adjustment',
      'Order Reservation',
      'Reservation Release'
    )
  ),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  previous_stock INTEGER NOT NULL CHECK (previous_stock >= 0),
  new_stock INTEGER NOT NULL CHECK (new_stock >= 0),
  reason TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_inv_tx_org_created
  ON public.inventory_transactions (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_tx_product_id
  ON public.inventory_transactions (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_tx_order_id
  ON public.inventory_transactions (order_id);
