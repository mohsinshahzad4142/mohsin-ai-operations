-- Part 8 Migration 0009: Human Approval Center, Configurable Approval Policies,
-- Audit Decisions/Comments, Modular Post-Approval Automation & Controlled Order Execution

-- 1. Organization Approval Policies (configurable role & inventory execution controls)
CREATE TABLE IF NOT EXISTS public.organization_approval_policies (
  organization_id UUID PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  allow_manager_approval BOOLEAN NOT NULL DEFAULT true,
  allow_member_approval BOOLEAN NOT NULL DEFAULT false,
  require_dual_control_above_amount NUMERIC(12, 2) CHECK (
    require_dual_control_above_amount IS NULL OR require_dual_control_above_amount >= 0
  ),
  reserve_stock_on_execution BOOLEAN NOT NULL DEFAULT true,
  backorder_policy TEXT NOT NULL DEFAULT 'Block' CHECK (
    backorder_policy IN ('Block', 'Allow Pending Without Reservation')
  ),
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_org_approval_policies_updated_at ON public.organization_approval_policies;
CREATE TRIGGER trg_org_approval_policies_updated_at
  BEFORE UPDATE ON public.organization_approval_policies
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Approval Requests (one canonical review record per organization + source document)
CREATE TABLE IF NOT EXISTS public.approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
  extraction_id UUID NOT NULL REFERENCES public.document_extractions(id) ON DELETE CASCADE,
  extraction_version INTEGER NOT NULL DEFAULT 1 CHECK (extraction_version >= 1),
  workflow_execution_id UUID REFERENCES public.workflow_executions(id) ON DELETE SET NULL,
  validation_report_id UUID REFERENCES public.order_validation_reports(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Pending Review' CHECK (
    status IN ('Pending Review', 'Approved', 'Rejected', 'Changes Requested')
  ),
  execution_state TEXT NOT NULL DEFAULT 'Not Executed' CHECK (
    execution_state IN (
      'Not Executed',
      'Approved Pending Execution',
      'Execution In Progress',
      'Executed',
      'Execution Failed',
      'Requires Review'
    )
  ),
  priority TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Normal', 'High', 'Urgent')),
  assigned_reviewer_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  customer_name_snapshot TEXT,
  order_reference TEXT,
  currency TEXT NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  item_count INTEGER NOT NULL DEFAULT 0 CHECK (item_count >= 0),
  estimated_total NUMERIC(12, 2),
  critical_count INTEGER NOT NULL DEFAULT 0 CHECK (critical_count >= 0),
  warning_count INTEGER NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  source_type TEXT NOT NULL CHECK (source_type IN ('pdf', 'email', 'structured_text')),
  original_proposal JSONB NOT NULL,
  edited_proposal JSONB,
  edit_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  has_material_edits BOOLEAN NOT NULL DEFAULT false,
  latest_decision_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  latest_decision_at TIMESTAMPTZ,
  latest_decision_reason TEXT,
  approved_order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_approval_requests_org_doc UNIQUE (organization_id, document_id)
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_org_status_created
  ON public.approval_requests (organization_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_requests_org_customer
  ON public.approval_requests (organization_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_approval_requests_org_reviewer
  ON public.approval_requests (organization_id, assigned_reviewer_id);

DROP TRIGGER IF EXISTS trg_approval_requests_updated_at ON public.approval_requests;
CREATE TRIGGER trg_approval_requests_updated_at
  BEFORE UPDATE ON public.approval_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Approval Decisions (append-only immutable audit log of approvals, rejections, edits & revalidations)
CREATE TABLE IF NOT EXISTS public.approval_decisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  approval_request_id UUID NOT NULL REFERENCES public.approval_requests(id) ON DELETE CASCADE,
  actor_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('Owner', 'Admin', 'Manager', 'Member')),
  decision_type TEXT NOT NULL CHECK (
    decision_type IN (
      'Submitted',
      'Approved',
      'Rejected',
      'Changes Requested',
      'Edited',
      'Revalidated'
    )
  ),
  reason TEXT,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  previous_snapshot JSONB,
  new_snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_approval_decisions_req_created
  ON public.approval_decisions (approval_request_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_approval_decisions_org_created
  ON public.approval_decisions (organization_id, created_at DESC);

-- 4. Approval Comments (append-only review notes, change requests & rationale)
CREATE TABLE IF NOT EXISTS public.approval_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  approval_request_id UUID NOT NULL REFERENCES public.approval_requests(id) ON DELETE CASCADE,
  author_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  comment_type TEXT NOT NULL DEFAULT 'Review Note' CHECK (
    comment_type IN (
      'Review Note',
      'Change Request',
      'Rejection Reason',
      'Approval Confirmation',
      'System Validation'
    )
  ),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 2000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_approval_comments_req_created
  ON public.approval_comments (approval_request_id, created_at ASC);

-- 5. Modular Post-Approval Automation Actions Registry
CREATE TABLE IF NOT EXISTS public.automation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  action_key TEXT NOT NULL CHECK (char_length(trim(action_key)) BETWEEN 2 AND 80),
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 150),
  description TEXT NOT NULL,
  step_order INTEGER NOT NULL CHECK (step_order >= 1),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  requires_approval BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_automation_actions_org_key UNIQUE (organization_id, action_key)
);

CREATE INDEX IF NOT EXISTS idx_automation_actions_org_order
  ON public.automation_actions (organization_id, step_order ASC);

DROP TRIGGER IF EXISTS trg_automation_actions_updated_at ON public.automation_actions;
CREATE TRIGGER trg_automation_actions_updated_at
  BEFORE UPDATE ON public.automation_actions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 6. Post-Approval Automation Executions (traceable, idempotent, locked against concurrent runs)
CREATE TABLE IF NOT EXISTS public.automation_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  approval_request_id UUID NOT NULL REFERENCES public.approval_requests(id) ON DELETE CASCADE,
  workflow_execution_id UUID REFERENCES public.workflow_executions(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL CHECK (char_length(trim(idempotency_key)) BETWEEN 4 AND 180),
  status TEXT NOT NULL DEFAULT 'Queued' CHECK (
    status IN ('Queued', 'In Progress', 'Completed', 'Failed', 'Blocked')
  ),
  trigger_type TEXT NOT NULL DEFAULT 'Manual Approval Execute' CHECK (
    trigger_type IN ('Manual Approval Execute', 'Manual Retry')
  ),
  triggered_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  failure_code TEXT,
  failure_message TEXT,
  attempt_number INTEGER NOT NULL DEFAULT 1 CHECK (attempt_number >= 1),
  started_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_automation_executions_org_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_automation_executions_org_created
  ON public.automation_executions (organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_automation_executions_approval_created
  ON public.automation_executions (approval_request_id, created_at DESC);

-- Prevent concurrent post-approval executions on the same approval request
CREATE UNIQUE INDEX IF NOT EXISTS uq_automation_executions_active_approval
  ON public.automation_executions (organization_id, approval_request_id)
  WHERE status IN ('Queued', 'In Progress');

DROP TRIGGER IF EXISTS trg_automation_executions_updated_at ON public.automation_executions;
CREATE TRIGGER trg_automation_executions_updated_at
  BEFORE UPDATE ON public.automation_executions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 7. Order Execution Records (1:1 duplicate-prevention link between approval & created order)
CREATE TABLE IF NOT EXISTS public.order_execution_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  approval_request_id UUID NOT NULL UNIQUE REFERENCES public.approval_requests(id) ON DELETE CASCADE,
  automation_execution_id UUID NOT NULL UNIQUE REFERENCES public.automation_executions(id) ON DELETE RESTRICT,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL CHECK (char_length(trim(idempotency_key)) BETWEEN 4 AND 180),
  source_document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE RESTRICT,
  source_extraction_id UUID NOT NULL REFERENCES public.document_extractions(id) ON DELETE RESTRICT,
  extracted_snapshot JSONB NOT NULL,
  edited_snapshot JSONB,
  verified_order_snapshot JSONB NOT NULL,
  inventory_transaction_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
  email_draft JSONB NOT NULL,
  email_delivery_status TEXT NOT NULL DEFAULT 'Draft Only (Provider Not Configured)' CHECK (
    email_delivery_status IN (
      'Draft Only (Provider Not Configured)',
      'Ready For Manual Review',
      'Send Blocked (No Provider)'
    )
  ),
  executed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT uq_order_execution_records_org_idempotency UNIQUE (organization_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_order_execution_records_org_created
  ON public.order_execution_records (organization_id, created_at DESC);

-- 8. Cross-organization integrity guard triggers
CREATE OR REPLACE FUNCTION public.enforce_approval_request_org_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_doc_org UUID;
  v_ext_org UUID;
  v_cust_org UUID;
BEGIN
  SELECT organization_id INTO v_doc_org FROM public.documents WHERE id = NEW.document_id;
  SELECT organization_id INTO v_ext_org FROM public.document_extractions WHERE id = NEW.extraction_id;

  IF v_doc_org IS NULL OR v_ext_org IS NULL THEN
    RAISE EXCEPTION 'Referenced document or extraction does not exist.';
  END IF;

  IF v_doc_org <> NEW.organization_id OR v_ext_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Cross-organization approval request reference is prohibited.';
  END IF;

  IF NEW.customer_id IS NOT NULL THEN
    SELECT organization_id INTO v_cust_org FROM public.customers WHERE id = NEW.customer_id;
    IF v_cust_org IS NULL OR v_cust_org <> NEW.organization_id THEN
      RAISE EXCEPTION 'Customer does not belong to the approval request organization.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_requests_org_guard ON public.approval_requests;
CREATE TRIGGER trg_approval_requests_org_guard
  BEFORE INSERT OR UPDATE OF organization_id, document_id, extraction_id, customer_id ON public.approval_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_request_org_consistency();

CREATE OR REPLACE FUNCTION public.enforce_approval_child_org_consistency()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_req_org UUID;
BEGIN
  SELECT organization_id INTO v_req_org
  FROM public.approval_requests
  WHERE id = NEW.approval_request_id;

  IF v_req_org IS NULL OR v_req_org <> NEW.organization_id THEN
    RAISE EXCEPTION 'Approval child record must belong to the same organization as the approval request.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_approval_decisions_org_guard ON public.approval_decisions;
CREATE TRIGGER trg_approval_decisions_org_guard
  BEFORE INSERT ON public.approval_decisions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_child_org_consistency();

DROP TRIGGER IF EXISTS trg_approval_comments_org_guard ON public.approval_comments;
CREATE TRIGGER trg_approval_comments_org_guard
  BEFORE INSERT ON public.approval_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_child_org_consistency();

DROP TRIGGER IF EXISTS trg_automation_executions_org_guard ON public.automation_executions;
CREATE TRIGGER trg_automation_executions_org_guard
  BEFORE INSERT OR UPDATE OF organization_id, approval_request_id ON public.automation_executions
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_child_org_consistency();

DROP TRIGGER IF EXISTS trg_order_execution_records_org_guard ON public.order_execution_records;
CREATE TRIGGER trg_order_execution_records_org_guard
  BEFORE INSERT ON public.order_execution_records
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_approval_child_org_consistency();

-- 9. Dynamic Role & Policy Authorization Helper (server-enforced RBAC + org policy)
CREATE OR REPLACE FUNCTION public.can_user_approve_org_orders(p_org_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_role TEXT;
  v_allow_manager BOOLEAN := true;
  v_allow_member BOOLEAN := false;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT role INTO v_role
  FROM public.organization_members
  WHERE organization_id = p_org_id
    AND user_id = v_user_id;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  IF v_role IN ('Owner', 'Admin') THEN
    RETURN true;
  END IF;

  SELECT allow_manager_approval, allow_member_approval
  INTO v_allow_manager, v_allow_member
  FROM public.organization_approval_policies
  WHERE organization_id = p_org_id;

  IF v_role = 'Manager' THEN
    RETURN COALESCE(v_allow_manager, true);
  END IF;

  IF v_role = 'Member' THEN
    RETURN COALESCE(v_allow_member, false);
  END IF;

  RETURN false;
END;
$$;

-- 10. Atomic Post-Approval Order & Inventory Execution RPC
-- Runs strictly in a single PostgreSQL transaction:
-- verifies approval status + org isolation + permission + no duplicate execution,
-- locks customer & products FOR UPDATE, computes server-side prices/totals,
-- creates order & order_items, reserves stock atomically, and writes inventory_transactions.
CREATE OR REPLACE FUNCTION public.execute_approved_order_atomic(
  p_org_id UUID,
  p_approval_id UUID,
  p_customer_id UUID,
  p_currency TEXT,
  p_order_date DATE,
  p_expected_delivery_date DATE,
  p_notes TEXT,
  p_items JSONB,
  p_use_catalog_prices BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_approval public.approval_requests;
  v_customer public.customers;
  v_existing_exec public.order_execution_records;
  v_reserve_stock BOOLEAN := true;
  v_backorder_policy TEXT := 'Block';
  v_order public.orders;
  v_order_number TEXT;
  v_source TEXT;
  v_subtotal NUMERIC(12, 2) := 0;
  v_total NUMERIC(12, 2) := 0;
  v_item JSONB;
  v_product public.products;
  v_qty INTEGER;
  v_unit_price NUMERIC(12, 2);
  v_line_total NUMERIC(12, 2);
  v_agg RECORD;
  v_available INTEGER;
  v_tx_id UUID;
  v_tx_ids UUID[] := ARRAY[]::UUID[];
  v_target_status TEXT := 'Pending';
  v_stock_reserved BOOLEAN := false;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.can_user_approve_org_orders(p_org_id) THEN
    RAISE EXCEPTION 'Insufficient approval permissions for this organization.';
  END IF;

  -- Lock canonical approval request row
  SELECT * INTO v_approval
  FROM public.approval_requests
  WHERE id = p_approval_id
    AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approval request not found in this organization.';
  END IF;

  IF v_approval.status <> 'Approved' THEN
    RAISE EXCEPTION 'Only Approved proposals can be executed (current status: %).', v_approval.status;
  END IF;

  IF v_approval.approved_order_id IS NOT NULL THEN
    RAISE EXCEPTION 'Order has already been created for this approval request.';
  END IF;

  SELECT * INTO v_existing_exec
  FROM public.order_execution_records
  WHERE approval_request_id = p_approval_id;

  IF FOUND THEN
    RAISE EXCEPTION 'Duplicate order execution blocked: record already exists.';
  END IF;

  SELECT reserve_stock_on_execution, backorder_policy
  INTO v_reserve_stock, v_backorder_policy
  FROM public.organization_approval_policies
  WHERE organization_id = p_org_id;

  v_reserve_stock := COALESCE(v_reserve_stock, true);
  v_backorder_policy := COALESCE(v_backorder_policy, 'Block');

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'An approved order must contain at least one validated line item.';
  END IF;

  SELECT * INTO v_customer
  FROM public.customers
  WHERE id = p_customer_id
    AND organization_id = p_org_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Verified customer not found in this organization.';
  END IF;

  IF v_customer.is_archived THEN
    RAISE EXCEPTION 'Cannot execute order for archived customer %.', v_customer.company_name;
  END IF;

  v_source := CASE v_approval.source_type
    WHEN 'pdf' THEN 'PDF'
    WHEN 'email' THEN 'Email'
    ELSE 'AI Agent'
  END;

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
    stock_reserved,
    stock_deducted,
    created_by
  ) VALUES (
    p_org_id,
    v_customer.id,
    v_order_number,
    COALESCE(p_order_date, CURRENT_DATE),
    p_expected_delivery_date,
    'Pending',
    0,
    0,
    0,
    0,
    COALESCE(NULLIF(trim(p_currency), ''), 'USD'),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_source,
    false,
    false,
    v_user_id
  )
  RETURNING * INTO v_order;

  -- Insert order items using verified organization catalog products and server-calculated totals
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := (v_item ->> 'quantity')::INTEGER;
    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Order item quantity must be a positive integer.';
    END IF;

    SELECT * INTO v_product
    FROM public.products
    WHERE id = (v_item ->> 'productId')::UUID
      AND organization_id = p_org_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Referenced catalog product does not belong to this organization.';
    END IF;

    IF NOT v_product.is_active THEN
      RAISE EXCEPTION 'Catalog product % (%) is inactive.', v_product.name, v_product.sku;
    END IF;

    IF v_product.currency <> v_order.currency THEN
      RAISE EXCEPTION 'Currency mismatch: catalog product % uses %, order uses %.',
        v_product.sku, v_product.currency, v_order.currency;
    END IF;

    IF p_use_catalog_prices THEN
      v_unit_price := round(v_product.selling_price, 2);
    ELSE
      v_unit_price := round(COALESCE((v_item ->> 'unitPrice')::NUMERIC, v_product.selling_price), 2);
    END IF;

    IF v_unit_price < 0 THEN
      RAISE EXCEPTION 'Unit price cannot be negative.';
    END IF;

    v_line_total := round(v_qty * v_unit_price, 2);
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
      0,
      v_line_total
    );
  END LOOP;

  -- Cumulative inventory availability check & atomic stock reservation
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

    IF v_reserve_stock THEN
      IF v_available < v_agg.total_qty THEN
        RAISE EXCEPTION 'Insufficient available stock for SKU % (%): available %, requested %.',
          v_product.sku, v_product.name, v_available, v_agg.total_qty;
      END IF;

      UPDATE public.products
      SET reserved_quantity = reserved_quantity + v_agg.total_qty,
          updated_at = timezone('utc', now())
      WHERE id = v_product.id;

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
        v_order.id,
        'Order Reservation',
        v_agg.total_qty,
        v_available,
        v_available - v_agg.total_qty,
        'Part 8 approved automation reservation for order ' || v_order.order_number,
        v_user_id
      )
      RETURNING id INTO v_tx_id;

      v_tx_ids := array_append(v_tx_ids, v_tx_id);
      v_target_status := 'Confirmed';
      v_stock_reserved := true;
    ELSE
      IF v_available < v_agg.total_qty AND v_backorder_policy = 'Block' THEN
        RAISE EXCEPTION 'Insufficient available stock for SKU % (%): available %, requested %.',
          v_product.sku, v_product.name, v_available, v_agg.total_qty;
      END IF;
    END IF;
  END LOOP;

  v_total := round(v_subtotal, 2);

  UPDATE public.orders
  SET subtotal = round(v_subtotal, 2),
      total_amount = v_total,
      status = v_target_status,
      stock_reserved = v_stock_reserved,
      updated_at = timezone('utc', now())
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  UPDATE public.approval_requests
  SET approved_order_id = v_order.id,
      updated_at = timezone('utc', now())
  WHERE id = p_approval_id;

  RETURN jsonb_build_object(
    'order', to_jsonb(v_order),
    'inventory_transaction_ids', to_jsonb(v_tx_ids)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_user_approve_org_orders(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.execute_approved_order_atomic(UUID, UUID, UUID, TEXT, DATE, DATE, TEXT, JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.can_user_approve_org_orders(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_approved_order_atomic(UUID, UUID, UUID, TEXT, DATE, DATE, TEXT, JSONB, BOOLEAN) TO authenticated;

-- 11. Row Level Security (RLS)
ALTER TABLE public.organization_approval_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_execution_records ENABLE ROW LEVEL SECURITY;

-- organization_approval_policies
DROP POLICY IF EXISTS org_approval_policies_select_member ON public.organization_approval_policies;
CREATE POLICY org_approval_policies_select_member
  ON public.organization_approval_policies
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS org_approval_policies_upsert_admin ON public.organization_approval_policies;
CREATE POLICY org_approval_policies_upsert_admin
  ON public.organization_approval_policies
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));

DROP POLICY IF EXISTS org_approval_policies_update_admin ON public.organization_approval_policies;
CREATE POLICY org_approval_policies_update_admin
  ON public.organization_approval_policies
  FOR UPDATE
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin']));

-- approval_requests: Members may view & submit proposals; authorized approvers may update
DROP POLICY IF EXISTS approval_requests_select_member ON public.approval_requests;
CREATE POLICY approval_requests_select_member
  ON public.approval_requests
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS approval_requests_insert_member ON public.approval_requests;
CREATE POLICY approval_requests_insert_member
  ON public.approval_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_org_member(organization_id)
    AND (submitted_by IS NULL OR submitted_by = auth.uid())
  );

DROP POLICY IF EXISTS approval_requests_update_approver ON public.approval_requests;
CREATE POLICY approval_requests_update_approver
  ON public.approval_requests
  FOR UPDATE
  TO authenticated
  USING (public.can_user_approve_org_orders(organization_id))
  WITH CHECK (public.can_user_approve_org_orders(organization_id));

-- approval_decisions (append-only)
DROP POLICY IF EXISTS approval_decisions_select_member ON public.approval_decisions;
CREATE POLICY approval_decisions_select_member
  ON public.approval_decisions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS approval_decisions_insert_member ON public.approval_decisions;
CREATE POLICY approval_decisions_insert_member
  ON public.approval_decisions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_org_member(organization_id)
    AND actor_user_id = auth.uid()
    AND (
      decision_type = 'Submitted'
      OR public.can_user_approve_org_orders(organization_id)
    )
  );

-- approval_comments (append-only)
DROP POLICY IF EXISTS approval_comments_select_member ON public.approval_comments;
CREATE POLICY approval_comments_select_member
  ON public.approval_comments
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS approval_comments_insert_member ON public.approval_comments;
CREATE POLICY approval_comments_insert_member
  ON public.approval_comments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_org_member(organization_id)
    AND author_user_id = auth.uid()
  );

-- automation_actions
DROP POLICY IF EXISTS automation_actions_select_member ON public.automation_actions;
CREATE POLICY automation_actions_select_member
  ON public.automation_actions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS automation_actions_manage_ops ON public.automation_actions;
CREATE POLICY automation_actions_manage_ops
  ON public.automation_actions
  FOR ALL
  TO authenticated
  USING (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']))
  WITH CHECK (public.has_org_role(organization_id, ARRAY['Owner', 'Admin', 'Manager']));

-- automation_executions
DROP POLICY IF EXISTS automation_executions_select_member ON public.automation_executions;
CREATE POLICY automation_executions_select_member
  ON public.automation_executions
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS automation_executions_insert_approver ON public.automation_executions;
CREATE POLICY automation_executions_insert_approver
  ON public.automation_executions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_user_approve_org_orders(organization_id)
    AND triggered_by = auth.uid()
  );

DROP POLICY IF EXISTS automation_executions_update_approver ON public.automation_executions;
CREATE POLICY automation_executions_update_approver
  ON public.automation_executions
  FOR UPDATE
  TO authenticated
  USING (public.can_user_approve_org_orders(organization_id))
  WITH CHECK (public.can_user_approve_org_orders(organization_id));

-- order_execution_records (immutable record)
DROP POLICY IF EXISTS order_execution_records_select_member ON public.order_execution_records;
CREATE POLICY order_execution_records_select_member
  ON public.order_execution_records
  FOR SELECT
  TO authenticated
  USING (public.is_org_member(organization_id));

DROP POLICY IF EXISTS order_execution_records_insert_approver ON public.order_execution_records;
CREATE POLICY order_execution_records_insert_approver
  ON public.order_execution_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.can_user_approve_org_orders(organization_id)
    AND executed_by = auth.uid()
  );
