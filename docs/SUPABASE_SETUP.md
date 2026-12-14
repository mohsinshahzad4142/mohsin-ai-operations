# Supabase Setup, Migrations & Multi-Tenancy Guide

This guide describes how to configure **Supabase Auth** and **PostgreSQL Row Level Security (RLS)** for **Mohsin AI Operations (Part 2)**.

---

## 1. Environment Variables

Configure your local `.env` or deployment environment secrets using `.env.example` as a template.

| Variable | Exposure | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) | Public client & server | Your Supabase project URL (`https://<project-ref>.supabase.co`). |
| `VITE_SUPABASE_ANON_KEY` (or `NEXT_PUBLIC_SUPABASE_ANON_KEY`) | Public client & server | Your Supabase anonymous/publishable key. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only** | Optional privileged key. Never prefix with `VITE_` or `NEXT_PUBLIC_`. |
| `GEMINI_API_KEY` | **Server only** | Required for Part 5–7 server-side Gemini AI endpoints (`/api/organizations/:id/ai/*`, `/documents/*`, `/workflows/*`). |
| `GEMINI_MODEL` | **Server only** | Optional Gemini model identifier (defaults to `gemini-4-hydrogen`). |
| `DOCUMENT_STORAGE_BUCKET` | **Server only** | Private Supabase Storage bucket name for uploaded PDFs (defaults to `business-documents`). |
| `MAX_PDF_UPLOAD_BYTES` | **Server only** | Optional maximum PDF size in bytes (defaults to `10485760`, 10 MB). |

> **Note:** Never commit `.env` files or real credentials into version control.

---

## 2. Database Migrations

Apply the SQL migrations in order inside the **Supabase SQL Editor** (or via Supabase CLI `supabase db push`):

1. `supabase/migrations/0001_profiles_organizations_members.sql`
   - Creates `public.profiles`, `public.organizations`, and `public.organization_members`.
   - Adds UUID primary keys, foreign keys with cascades, unique constraints, indexes, and `created_at` / `updated_at` triggers.
   - Adds `handle_new_auth_user()` trigger to provision a profile automatically when a user registers via Supabase Auth.
   - Adds `prevent_profile_identity_tamper()` trigger to block direct profile email or ID spoofing.

2. `supabase/migrations/0002_rls_policies.sql`
   - Enables PostgreSQL Row Level Security (`ENABLE ROW LEVEL SECURITY`) on `profiles`, `organizations`, and `organization_members`.
   - Defines `SECURITY DEFINER` helpers (`is_org_member`, `has_org_role`) to prevent recursive RLS checks.
   - Defines `create_organization_with_owner` RPC so organization creation and `Owner` assignment execute atomically.
   - Prevents cross-organization data reads, blocks self-privilege escalation, and restricts membership changes to `Owner` and `Admin`.

3. `supabase/migrations/0003_organization_invitations_foundation.sql`
   - Creates `public.organization_invitations` schema and RLS policies restricted to organization `Owner` and `Admin` roles (foundation only; email delivery is planned for a later phase).

4. `supabase/migrations/0004_customers_products_inventory_orders.sql`
   - Creates `public.customers`, `public.products`, `public.organization_order_counters`, `public.orders`, `public.order_items`, and `public.inventory_transactions`.
   - Enforces org-scoped uniqueness (`(organization_id, lower(customer_code))`, `(organization_id, lower(sku))`, `(organization_id, order_number)`), non-negative price/stock constraints (`reserved_quantity <= stock_quantity`), and cross-organization referential triggers.

5. `supabase/migrations/0005_part4_rls_and_functions.sql`
   - Enables RLS on all Part 4 tables and routes stock/order mutations through atomic `SECURITY DEFINER` RPCs (`adjust_product_inventory_atomic`, `create_order_atomic`, `update_draft_order_atomic`, `transition_order_status_atomic`, `next_organization_order_number`) using `FOR UPDATE` row locks.

6. `supabase/migrations/0006_ai_usage_logs.sql`
   - Creates `public.ai_usage_logs` with organization-scoped RLS policies to track AI request metadata (`model_name`, `request_type`, `input_tokens`, `output_tokens`, `token_count_source`, `request_status`, `error_code`, `created_at`) without storing raw prompts or business inputs.

7. `supabase/migrations/0007_documents_and_extractions.sql`
   - Creates `public.documents`, `public.email_sources`, `public.document_extractions` (unique per `document_id` so retries never duplicate extraction rows), and `public.extraction_events`.
   - Enables RLS across all 4 tables, adds cross-organization referential integrity triggers, and provisions the private `business-documents` Supabase Storage bucket with org-scoped storage policies (`org/{organization_id}/documents/{document_id}/{filename}`).

8. `supabase/migrations/0008_validation_and_workflows.sql`
   - Extends `public.ai_usage_logs` `request_type` check constraint to include `'order_validation'`.
   - Creates `public.workflow_definitions`, `public.workflow_executions` (with partial unique index `uq_workflow_executions_active_doc` guarding concurrent active executions per document), `public.workflow_step_logs`, and `public.order_validation_reports`.
   - Adds cross-organization referential integrity triggers (`enforce_workflow_execution_org_consistency`, `enforce_workflow_child_org_consistency`) and organization-scoped RLS policies (`Owner`, `Admin`, `Manager` write access; all org members read access).

9. `supabase/migrations/0009_approvals_and_automation.sql`
   - Creates `public.organization_approval_policies`, `public.approval_requests`, `public.approval_decisions`, `public.approval_comments`, `public.automation_executions`, and `public.order_execution_records`.
   - Enforces organization-scoped RLS, cross-organization consistency triggers, and idempotent post-approval order creation & stock reservation controls.

10. `supabase/migrations/0010_analytics_audit_security_hardening.sql`
   - Extends `public.ai_usage_logs` with `duration_ms` and `correlation_id`, expands `request_type` allowlist, and adds composite indexes for Part 9 analytics queries (`orders`, `inventory_transactions`, `approval_requests`, `automation_executions`, `ai_usage_logs`).
   - Creates `public.audit_logs` with RLS restricting `security` category events strictly to `Owner` and `Admin` roles and personal unassociated auth events to `actor_user_id = auth.uid()`.
   - Revokes direct `UPDATE` and `DELETE` privileges from `authenticated` / `anon` and installs `BEFORE UPDATE` `prevent_append_only_update()` triggers on append-only telemetry and audit tables (`audit_logs`, `ai_usage_logs`, `extraction_events`, `workflow_step_logs`, `approval_decisions`, `approval_comments`, `order_execution_records`).

---

## 3. Supabase Auth Redirect URLs

In **Supabase Dashboard → Authentication → URL Configuration**, add your application URLs:

- **Site URL**: `https://your-app-domain` (or `http://localhost:3000` for local development)
- **Additional Redirect URLs**:
  - `http://localhost:3000/onboarding`
  - `http://localhost:3000/reset-password`
  - `https://your-app-domain/onboarding`
  - `https://your-app-domain/reset-password`

---

## 4. Organization Roles & Access Matrix

| Role | View Org, Customers, Products, Orders & Operational Analytics | View Financial Order Values & Export CSV | Create/Edit Customers, Products, Stock & Orders | View Security Audit Events & Manage Members | Delete Org |
| --- | --- | --- | --- | --- | --- |
| `Owner` | Yes | Yes | Yes | Yes (including assigning Admin/Owner) | Yes |
| `Admin` | Yes | Yes | Yes | Yes (cannot assign or remove Owner) | No |
| `Manager` | Yes | Yes | Yes | No | No |
| `Member` | Yes (financial totals hidden) | No | No | No | No |
