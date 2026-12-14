-- Part 4 Migration 0005: Row Level Security (RLS) & Atomic Business Operations

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_order_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_transactions ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- RLS POLICIES: customers
-- ==============================================================================
DROP POLICY IF EXISTS customers_select_org_members ON public.customers;
CREATE POLICY customers_select_org_members
  ON public.customers
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS customers_insert_ops_roles ON public.customers;
CREATE POLICY customers_insert_ops_roles
  ON public.customers
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS customers_update_ops_roles ON public.customers;
CREATE POLICY customers_update_ops_roles
  ON public.customers
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS customers_delete_admin_roles ON public.customers;
CREATE POLICY customers_delete_admin_roles
  ON public.customers
  FOR DELETE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));

-- ==============================================================================
-- RLS POLICIES: products
-- ==============================================================================
DROP POLICY IF EXISTS products_select_org_members ON public.products;
CREATE POLICY products_select_org_members
  ON public.products
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS products_insert_ops_roles ON public.products;
CREATE POLICY products_insert_ops_roles
  ON public.products
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS products_update_ops_roles ON public.products;
CREATE POLICY products_update_ops_roles
  ON public.products
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

DROP POLICY IF EXISTS products_delete_admin_roles ON public.products;
CREATE POLICY products_delete_admin_roles
  ON public.products
  FOR DELETE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));

-- ==============================================================================
-- RLS POLICIES: orders & order_items
-- ==============================================================================
DROP POLICY IF EXISTS orders_select_org_members ON public.orders;
CREATE POLICY orders_select_org_members
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

-- Force order creation and status mutations through atomic RPC functions
DROP POLICY IF EXISTS orders_insert_via_rpc_only ON public.orders;
CREATE POLICY orders_insert_via_rpc_only
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS orders_update_via_rpc_only ON public.orders;
CREATE POLICY orders_update_via_rpc_only
  ON public.orders
  FOR UPDATE
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS orders_delete_draft_admin_only ON public.orders;
CREATE POLICY orders_delete_draft_admin_only
  ON public.orders
  FOR DELETE
  TO authenticated
  USING (
    status = 'Draft'
    AND public.has_org_role(organization_id, ARRAY['Owner', 'Admin'])
  );

DROP POLICY IF EXISTS order_items_select_via_order ON public.order_items;
CREATE POLICY order_items_select_via_order
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_items.order_id
        AND public.is_org_member(o.organization_id)
    )
  );

DROP POLICY IF EXISTS order_items_mutate_via_rpc_only ON public.order_items;
CREATE POLICY order_items_mutate_via_rpc_only
  ON public.order_items
  FOR ALL
  TO authenticated
  USING (false)
  WITH CHECK (false);

-- ==============================================================================
-- RLS POLICIES: inventory_transactions & counters
-- ==============================================================================
DROP POLICY IF EXISTS inv_tx_select_org_members ON public.inventory_transactions;
CREATE POLICY inv_tx_select_org_members
  ON public.inventory_transactions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

-- Prevent fabricated or un-audited transaction inserts; all mutations happen atomically via RPCs
DROP POLICY IF EXISTS inv_tx_insert_via_rpc_only ON public.inventory_transactions;
CREATE POLICY inv_tx_insert_via_rpc_only
  ON public.inventory_transactions
  FOR INSERT
  TO authenticated
  WITH CHECK (false);

DROP POLICY IF EXISTS order_counters_no_direct_access ON public.organization_order_counters;
CREATE POLICY order_counters_no_direct_access
  ON public.organization_order_counters
  FOR ALL
  TO authenticated
  USING (false)
  WITH CHECK (false);

-- ==============================================================================
-- ATOMIC BUSINESS FUNCTIONS
-- ==============================================================================

-- 1. Concurrency-safe order number generator per organization
CREATE OR REPLACE FUNCTION public.next_organization_order_number(p_org_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq INTEGER;
BEGIN
  INSERT INTO public.organization_order_counters (organization_id, last_sequence)
  VALUES (p_org_id, 1)
  ON CONFLICT (organization_id)
  DO UPDATE SET
    last_sequence = public.organization_order_counters.last_sequence + 1,
    updated_at = timezone('utc', now())
  RETURNING last_sequence INTO v_seq;

  RETURN 'ORD-' || to_char(timezone('utc', now()), 'YYYY') || '-' || lpad(v_seq::TEXT, 5, '0');
END;
$$;

-- 2. Atomic inventory Stock In / Adjustment
CREATE OR REPLACE FUNCTION public.adjust_product_inventory_atomic(
  p_org_id UUID,
  p_product_id UUID,
  p_transaction_type TEXT,
  p_quantity_delta INTEGER,
  p_reason TEXT
)
RETURNS public.products
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_product public.products;
  v_new_stock INTEGER;
  v_clean_reason TEXT;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_org_role(p_org_id, ARRAY['Owner', 'Admin', 'Manager']) THEN
    RAISE EXCEPTION 'Only Owners, Admins, or Managers can modify inventory.';
  END IF;

  IF p_transaction_type NOT IN ('Stock In', 'Adjustment') THEN
    RAISE EXCEPTION 'Unsupported manual inventory operation: %', p_transaction_type;
  END IF;

  v_clean_reason := trim(COALESCE(p_reason, ''));
  IF char_length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'A descriptive reason (at least 3 characters) is required.';
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = p_product_id
    AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Product not found in this organization.';
  END IF;

  IF p_transaction_type = 'Stock In' THEN
    IF p_quantity_delta <= 0 THEN
      RAISE EXCEPTION 'Stock In quantity must be greater than zero.';
    END IF;
    v_new_stock := v_product.stock_quantity + p_quantity_delta;
  ELSE
    IF p_quantity_delta = 0 THEN
      RAISE EXCEPTION 'Adjustment delta cannot be zero.';
    END IF;
    v_new_stock := v_product.stock_quantity + p_quantity_delta;
  END IF;

  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'Stock quantity cannot become negative (current: %, delta: %).',
      v_product.stock_quantity, p_quantity_delta;
  END IF;

  IF v_new_stock < v_product.reserved_quantity THEN
    RAISE EXCEPTION 'Stock quantity (%) cannot be lower than currently reserved units (%).',
      v_new_stock, v_product.reserved_quantity;
  END IF;

  UPDATE public.products
  SET stock_quantity = v_new_stock,
      updated_at = timezone('utc', now())
  WHERE id = v_product.id
  RETURNING * INTO v_product;

  INSERT INTO public.inventory_transactions (
    organization_id,
    product_id,
    order_id,
    transaction_type,
    quantity,
    previous_stock,
    new_stock,
    reason,
    created_by
  ) VALUES (
    p_org_id,
    v_product.id,
    NULL,
    p_transaction_type,
    abs(p_quantity_delta),
    v_product.stock_quantity - p_quantity_delta,
    v_new_stock,
    v_clean_reason,
    v_user_id
  );

  RETURN v_product;
END;
$$;

-- 3. Atomic Create Order (Draft or Pending) with multi-item snapshot calculation
CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_org_id UUID,
  p_customer_id UUID,
  p_status TEXT,
  p_source TEXT,
  p_order_date DATE,
  p_expected_delivery_date DATE,
  p_tax_amount NUMERIC,
  p_discount_amount NUMERIC,
  p_currency TEXT,
  p_notes TEXT,
  p_items JSONB
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_customer public.customers;
  v_order public.orders;
  v_order_number TEXT;
  v_subtotal NUMERIC(12, 2) := 0;
  v_total NUMERIC(12, 2) := 0;
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_price NUMERIC(12, 2);
  v_item_discount NUMERIC(12, 2);
  v_line_total NUMERIC(12, 2);
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_org_role(p_org_id, ARRAY['Owner', 'Admin', 'Manager']) THEN
    RAISE EXCEPTION 'Insufficient role permissions to create orders.';
  END IF;

  IF p_status NOT IN ('Draft', 'Pending') THEN
    RAISE EXCEPTION 'New orders must be created in Draft or Pending status.';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'An order must contain at least one line item.';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
    AND organization_id = p_org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found in this organization.';
  END IF;

  IF v_customer.is_archived THEN
    RAISE EXCEPTION 'Cannot create an order for an archived customer.';
  END IF;

  IF COALESCE(p_tax_amount, 0) < 0 OR COALESCE(p_discount_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Tax and order discount amounts cannot be negative.';
  END IF;

  v_order_number := public.next_organization_order_number(p_org_id);

  INSERT INTO public.orders (
    organization_id,
    customer_id,
    order_number,
    order_date,
    expected_delivery_date,
    status,
    subtotal,
    tax_amount,
    discount_amount,
    total_amount,
    currency,
    notes,
    source,
    created_by
  ) VALUES (
    p_org_id,
    p_customer_id,
    v_order_number,
    COALESCE(p_order_date, CURRENT_DATE),
    p_expected_delivery_date,
    p_status,
    0,
    round(COALESCE(p_tax_amount, 0), 2),
    round(COALESCE(p_discount_amount, 0), 2),
    0,
    COALESCE(NULLIF(trim(p_currency), ''), 'USD'),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    COALESCE(NULLIF(trim(p_source), ''), 'Manual'),
    v_user_id
  )
  RETURNING * INTO v_order;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_price := round((v_item ->> 'unitPrice')::NUMERIC, 2);
    v_item_discount := round(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 2);

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Order item quantity must be greater than zero.';
    END IF;
    IF v_unit_price IS NULL OR v_unit_price < 0 THEN
      RAISE EXCEPTION 'Order item unit price cannot be negative.';
    END IF;
    IF v_item_discount < 0 OR v_item_discount > (v_qty * v_unit_price) THEN
      RAISE EXCEPTION 'Order item discount cannot be negative or exceed line gross total.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item ->> 'productId')::UUID
      AND organization_id = p_org_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced product does not belong to this organization.';
    END IF;

    IF NOT v_product.is_active THEN
      RAISE EXCEPTION 'Product % (%) is archived/inactive.', v_product.name, v_product.sku;
    END IF;

    IF v_product.currency <> v_order.currency THEN
      RAISE EXCEPTION 'Currency mismatch: product % uses %, order uses %.',
        v_product.sku, v_product.currency, v_order.currency;
    END IF;

    v_line_total := round((v_qty * v_unit_price) - v_item_discount, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_name_snapshot,
      sku_snapshot,
      quantity,
      unit_price,
      discount,
      line_total
    ) VALUES (
      v_order.id,
      v_product.id,
      v_product.name,
      v_product.sku,
      v_qty,
      v_unit_price,
      v_item_discount,
      v_line_total
    );
  END LOOP;

  IF COALESCE(p_discount_amount, 0) > v_subtotal THEN
    RAISE EXCEPTION 'Order-level discount cannot exceed subtotal (%).', v_subtotal;
  END IF;

  v_total := round(v_subtotal - COALESCE(p_discount_amount, 0) + COALESCE(p_tax_amount, 0), 2);

  UPDATE public.orders
  SET subtotal = round(v_subtotal, 2),
      total_amount = v_total
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

-- 4. Atomic Edit Draft Order
CREATE OR REPLACE FUNCTION public.update_draft_order_atomic(
  p_org_id UUID,
  p_order_id UUID,
  p_customer_id UUID,
  p_order_date DATE,
  p_expected_delivery_date DATE,
  p_tax_amount NUMERIC,
  p_discount_amount NUMERIC,
  p_notes TEXT,
  p_items JSONB
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_order public.orders;
  v_customer public.customers;
  v_subtotal NUMERIC(12, 2) := 0;
  v_total NUMERIC(12, 2) := 0;
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_price NUMERIC(12, 2);
  v_item_discount NUMERIC(12, 2);
  v_line_total NUMERIC(12, 2);
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_org_role(p_org_id, ARRAY['Owner', 'Admin', 'Manager']) THEN
    RAISE EXCEPTION 'Insufficient role permissions to edit orders.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found in this organization.';
  END IF;

  IF v_order.status <> 'Draft' THEN
    RAISE EXCEPTION 'Only Draft orders can be edited (current status: %).', v_order.status;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'An order must contain at least one line item.';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
    AND organization_id = p_org_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found in this organization.';
  END IF;

  IF COALESCE(p_tax_amount, 0) < 0 OR COALESCE(p_discount_amount, 0) < 0 THEN
    RAISE EXCEPTION 'Tax and discount amounts cannot be negative.';
  END IF;

  DELETE FROM public.order_items WHERE order_id = v_order.id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    v_unit_price := round((v_item ->> 'unitPrice')::NUMERIC, 2);
    v_item_discount := round(COALESCE((v_item ->> 'discount')::NUMERIC, 0), 2);

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Order item quantity must be greater than zero.';
    END IF;
    IF v_unit_price IS NULL OR v_unit_price < 0 THEN
      RAISE EXCEPTION 'Order item unit price cannot be negative.';
    END IF;
    IF v_item_discount < 0 OR v_item_discount > (v_qty * v_unit_price) THEN
      RAISE EXCEPTION 'Order item discount cannot be negative or exceed line gross total.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item ->> 'productId')::UUID
      AND organization_id = p_org_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced product does not belong to this organization.';
    END IF;

    IF v_product.currency <> v_order.currency THEN
      RAISE EXCEPTION 'Currency mismatch: product % uses %, order uses %.',
        v_product.sku, v_product.currency, v_order.currency;
    END IF;

    v_line_total := round((v_qty * v_unit_price) - v_item_discount, 2);
    v_subtotal := v_subtotal + v_line_total;

    INSERT INTO public.order_items (
      order_id,
      product_id,
      product_name_snapshot,
      sku_snapshot,
      quantity,
      unit_price,
      discount,
      line_total
    ) VALUES (
      v_order.id,
      v_product.id,
      v_product.name,
      v_product.sku,
      v_qty,
      v_unit_price,
      v_item_discount,
      v_line_total
    );
  END LOOP;

  IF COALESCE(p_discount_amount, 0) > v_subtotal THEN
    RAISE EXCEPTION 'Order-level discount cannot exceed subtotal (%).', v_subtotal;
  END IF;

  v_total := round(v_subtotal - COALESCE(p_discount_amount, 0) + COALESCE(p_tax_amount, 0), 2);

  UPDATE public.orders
  SET customer_id = p_customer_id,
      order_date = COALESCE(p_order_date, v_order.order_date),
      expected_delivery_date = p_expected_delivery_date,
      subtotal = round(v_subtotal, 2),
      tax_amount = round(COALESCE(p_tax_amount, 0), 2),
      discount_amount = round(COALESCE(p_discount_amount, 0), 2),
      total_amount = v_total,
      notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      updated_at = timezone('utc', now())
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

-- 5. Atomic Order Lifecycle Transition & Inventory Reservation/Deduction/Release
CREATE OR REPLACE FUNCTION public.transition_order_status_atomic(
  p_org_id UUID,
  p_order_id UUID,
  p_target_status TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_order public.orders;
  v_agg RECORD;
  v_product public.products;
  v_available INTEGER;
  v_prev_stock INTEGER;
  v_new_stock INTEGER;
  v_valid BOOLEAN := false;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_org_role(p_org_id, ARRAY['Owner', 'Admin', 'Manager']) THEN
    RAISE EXCEPTION 'Insufficient role permissions to transition order status.';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
    AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found in this organization.';
  END IF;

  IF v_order.status = p_target_status THEN
    RAISE EXCEPTION 'Order is already in % status.', p_target_status;
  END IF;

  -- Strictly validated lifecycle transitions
  v_valid := CASE v_order.status
    WHEN 'Draft' THEN p_target_status IN ('Pending', 'Cancelled')
    WHEN 'Pending' THEN p_target_status IN ('Confirmed', 'Cancelled')
    WHEN 'Confirmed' THEN p_target_status IN ('Processing', 'Cancelled')
    WHEN 'Processing' THEN p_target_status IN ('Shipped', 'Cancelled')
    WHEN 'Shipped' THEN p_target_status IN ('Delivered')
    ELSE false
  END;

  IF NOT v_valid THEN
    RAISE EXCEPTION 'Invalid order transition from % to %.', v_order.status, p_target_status;
  END IF;

  -- Pending -> Confirmed: validate available stock & reserve atomically (exactly once)
  IF p_target_status = 'Confirmed' AND NOT v_order.stock_reserved AND NOT v_order.stock_deducted THEN
    FOR v_agg IN
      SELECT oi.product_id, SUM(oi.quantity)::INTEGER AS total_qty
      FROM public.order_items oi
      WHERE oi.order_id = v_order.id
      GROUP BY oi.product_id
      ORDER BY oi.product_id
    LOOP
      SELECT * INTO v_product
      FROM public.products
      WHERE id = v_agg.product_id
        AND organization_id = p_org_id
      FOR UPDATE;

      v_available := v_product.stock_quantity - v_product.reserved_quantity;
      IF v_available < v_agg.total_qty THEN
        RAISE EXCEPTION 'Insufficient available stock for SKU % (%): available %, requested %.',
          v_product.sku, v_product.name, v_available, v_agg.total_qty;
      END IF;

      UPDATE public.products
      SET reserved_quantity = reserved_quantity + v_agg.total_qty,
          updated_at = timezone('utc', now())
      WHERE id = v_product.id;

      INSERT INTO public.inventory_transactions (
        organization_id, product_id, order_id, transaction_type, quantity,
        previous_stock, new_stock, reason, created_by
      ) VALUES (
        p_org_id, v_product.id, v_order.id, 'Order Reservation', v_agg.total_qty,
        v_available, v_available - v_agg.total_qty,
        COALESCE(NULLIF(trim(p_reason), ''), 'Reserved stock for confirmed order ' || v_order.order_number),
        v_user_id
      );
    END LOOP;

    v_order.stock_reserved := true;
  END IF;

  -- Shipped -> Delivered: deduct physical stock & clear reservation (exactly once)
  IF p_target_status = 'Delivered' AND v_order.stock_reserved AND NOT v_order.stock_deducted THEN
    FOR v_agg IN
      SELECT oi.product_id, SUM(oi.quantity)::INTEGER AS total_qty
      FROM public.order_items oi
      WHERE oi.order_id = v_order.id
      GROUP BY oi.product_id
      ORDER BY oi.product_id
    LOOP
      SELECT * INTO v_product
      FROM public.products
      WHERE id = v_agg.product_id
        AND organization_id = p_org_id
      FOR UPDATE;

      v_prev_stock := v_product.stock_quantity;
      v_new_stock := v_prev_stock - v_agg.total_qty;
      IF v_new_stock < 0 THEN
        RAISE EXCEPTION 'Stock deduction would cause negative stock for SKU %.', v_product.sku;
      END IF;

      UPDATE public.products
      SET stock_quantity = v_new_stock,
          reserved_quantity = GREATEST(0, reserved_quantity - v_agg.total_qty),
          updated_at = timezone('utc', now())
      WHERE id = v_product.id;

      INSERT INTO public.inventory_transactions (
        organization_id, product_id, order_id, transaction_type, quantity,
        previous_stock, new_stock, reason, created_by
      ) VALUES (
        p_org_id, v_product.id, v_order.id, 'Stock Out', v_agg.total_qty,
        v_prev_stock, v_new_stock,
        COALESCE(NULLIF(trim(p_reason), ''), 'Delivered order ' || v_order.order_number),
        v_user_id
      );
    END LOOP;

    v_order.stock_reserved := false;
    v_order.stock_deducted := true;
  END IF;

  -- Any cancellable status -> Cancelled: release active stock reservations
  IF p_target_status = 'Cancelled' AND v_order.stock_reserved AND NOT v_order.stock_deducted THEN
    FOR v_agg IN
      SELECT oi.product_id, SUM(oi.quantity)::INTEGER AS total_qty
      FROM public.order_items oi
      WHERE oi.order_id = v_order.id
      GROUP BY oi.product_id
      ORDER BY oi.product_id
    LOOP
      SELECT * INTO v_product
      FROM public.products
      WHERE id = v_agg.product_id
        AND organization_id = p_org_id
      FOR UPDATE;

      v_available := v_product.stock_quantity - v_product.reserved_quantity;

      UPDATE public.products
      SET reserved_quantity = GREATEST(0, reserved_quantity - v_agg.total_qty),
          updated_at = timezone('utc', now())
      WHERE id = v_product.id;

      INSERT INTO public.inventory_transactions (
        organization_id, product_id, order_id, transaction_type, quantity,
        previous_stock, new_stock, reason, created_by
      ) VALUES (
        p_org_id, v_product.id, v_order.id, 'Reservation Release', v_agg.total_qty,
        v_available, v_available + v_agg.total_qty,
        COALESCE(NULLIF(trim(p_reason), ''), 'Released reservation for cancelled order ' || v_order.order_number),
        v_user_id
      );
    END LOOP;

    v_order.stock_reserved := false;
  END IF;

  UPDATE public.orders
  SET status = p_target_status,
      stock_reserved = v_order.stock_reserved,
      stock_deducted = v_order.stock_deducted,
      updated_at = timezone('utc', now())
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.next_organization_order_number(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.adjust_product_inventory_atomic(UUID, UUID, TEXT, INTEGER, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_order_atomic(UUID, UUID, TEXT, TEXT, DATE, DATE, NUMERIC, NUMERIC, TEXT, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.update_draft_order_atomic(UUID, UUID, UUID, DATE, DATE, NUMERIC, NUMERIC, TEXT, JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.transition_order_status_atomic(UUID, UUID, TEXT, TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.adjust_product_inventory_atomic(UUID, UUID, TEXT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(UUID, UUID, TEXT, TEXT, DATE, DATE, NUMERIC, NUMERIC, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_draft_order_atomic(UUID, UUID, UUID, DATE, DATE, NUMERIC, NUMERIC, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_order_status_atomic(UUID, UUID, TEXT, TEXT) TO authenticated;
