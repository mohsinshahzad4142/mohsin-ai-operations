# Mohsin AI Operations

An enterprise multi-tenant B2B business operations SaaS built for wholesalers, distributors, and operations teams to manage customers, catalogs, inventory, orders, AI-assisted document extraction, deterministic order validation, human-in-the-loop approvals, analytics, and append-only audit logs.

> **Status:** Part 10 — Final Testing, Optimization & Production Readiness Complete  
> Automated unit and HTTP route tests, route-based code splitting, live backend approvals & dashboard wiring, dual-control enforcement, security hardening, and production documentation are complete.

---

## Core Capabilities

- **Authentication & Multi-Tenant Organizations (Part 2)**: Supabase Auth email/password login, registration, forgot/reset password, session persistence, protected workspace routes, isolated organization workspaces (`Owner`, `Admin`, `Manager`, `Member`), and PostgreSQL Row Level Security.
- **Business Operations Overview (Part 3)**: Live KPI metrics, daily order volume chart, recent orders table, operational activity feed, and live AI pipeline summary on `/overview`.
- **Customers, Catalog, Inventory & Orders (Part 4)**: Organization-scoped customer directory, product SKU catalog with reorder thresholds, atomic `Stock In` / `Adjustment` inventory ledger transactions preventing negative stock, concurrency-safe sequential order numbers, and transactional order lifecycle transitions (`Draft → Pending → Confirmed → Processing → Shipped → Delivered` / `Cancelled`).
- **Gemini AI Processing Engine (Part 5)**: Server-side `@google/genai` engine (`gemini-4-hydrogen` default), strict JSON schema parsing and grounding, read-only order intent proposals with catalog verification, uncertainty classifications, sliding-window per-user/org rate limiting, and metadata-only `ai_usage_logs`.
- **PDF & Email Order Extraction (Part 6)**: Private Supabase Storage (`business-documents`), `.pdf` binary header & size validation, `pdfjs-dist` reading-order text extraction with scanned-PDF detection, manual email text ingestion, structured `DocumentExtraction` records with source snippets and page references, and side-by-side extraction review on `/ai-processing`.
- **AI Validation & Agent Workflows (Part 7)**: Deterministic validation agents (`CustomerMatchingAgent`, `ProductMatchingAgent`, `QuantityValidationAgent`, `PriceCurrencyValidationAgent`, read-only `InventoryValidationAgent`) paired with Gemini `ValidationSummaryAgent`, tracked through a 7-stage traceable workflow engine with concurrent locks and retries on `/workflows` and `/ai-processing`.
- **Human Approval Center & Controlled Automation (Part 8)**: Live approvals queue, proposal editor with live deterministic revalidation, `Approve` / `Reject` / `Request Changes` workflow actions with mandatory confirmation and review comments, dual-control threshold enforcement (`require_dual_control_above_amount`), atomic post-approval order creation & stock reservation (`execute_approved_order_atomic`), idempotent retry handling, and confirmation email draft generation on `/approvals`.
- **Analytics, Security Hardening & Audit Logs (Part 9)**: Role-aware business & AI usage analytics (`/analytics`), formula-safe CSV exports, `X-Content-Type-Options`/`Referrer-Policy`/`Cache-Control` headers, database error sanitization, and immutable `audit_logs` inspection (`/activity-logs`) with RBAC-gated security events.
- **Performance & QA (Part 10)**: React lazy-loaded route bundles with Vite/Rolldown vendor chunks and automated test suite (`npm test`) covering RBAC, validation, CSV injection, audit redaction, rate limits, PDF/email ingestion, deterministic validation, dual-control approvals, and analytics redaction.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Motion, `@supabase/supabase-js`
- **Backend Server**: Node.js, Express 4, `@google/genai`, `pdfjs-dist`, `multer` (Vite middleware in development; built static bundle served on port `3000` in production)
- **Database, Auth & Storage**: Supabase Auth, PostgreSQL with Row Level Security & `SECURITY DEFINER` atomic RPCs (`supabase/migrations/0001`–`0010`), and private Supabase Storage (`business-documents`)

---

## Folder Structure

```text
.
├── .env.example                     # Environment variable template (placeholders only)
├── docs/
│   └── SUPABASE_SETUP.md            # Supabase setup, migrations 0001–0010 & RBAC matrix
├── supabase/
│   └── migrations/                  # PostgreSQL schema, RLS, Storage policies & atomic RPCs
├── server.ts                        # Express + Vite / production static server (port 3000)
├── server/
│   ├── ai/                          # Modular Gemini AI engine & telemetry tracker
│   ├── analytics/                   # Business & AI usage aggregation service
│   ├── automation/                  # Approval policies, workflow service & execution engine
│   ├── documents/                   # PDF validator, pdfjs extractor, email validator & pipeline
│   ├── validation/                  # Deterministic validation agents & 7-stage workflow engine
│   ├── storage/                     # Private Supabase Storage adapter
│   ├── lib/                         # supabaseServer, businessValidation, auditService, csvExport, errorSanitizer
│   ├── middleware/                  # authMiddleware (JWT/RBAC), rateLimitMiddleware
│   └── routes/                      # Express API routers mounted under /api
├── src/
│   ├── components/                  # Reusable UI primitives, AI review panels, modals & forms
│   ├── hooks/                       # Auth session, navigation & dashboard hooks
│   ├── layouts/                     # Responsive SaaS DashboardLayout
│   ├── pages/                       # Lazy-loaded auth & business operations workspace views
│   ├── services/                    # Typed frontend API clients & auth services
│   └── types/                       # Shared TypeScript contracts
└── tests/                           # Automated unit & API route test suite (node:test via tsx)
```

---

## Local Setup & Commands

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and populate your Supabase URL, Supabase anon key (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`), and server-only `GEMINI_API_KEY` (plus optional tuning variables). See `docs/SUPABASE_SETUP.md` for details.

3. **Apply Supabase database migrations**
   Execute `supabase/migrations/0001` through `0010` sequentially in your Supabase SQL Editor or via Supabase CLI, and configure Auth redirect URLs (`/onboarding`, `/reset-password`).

4. **Development & verification commands**
   ```bash
   npm run dev      # Start Express + Vite dev server on http://localhost:3000
   npm run lint     # Run TypeScript static type-checking (tsc --noEmit)
   npm test         # Run automated unit and API tests (tsx --test tests/*.test.ts)
   npm run build    # Build optimized production client bundle into dist/
   npm start        # Run production Node server serving dist/ and /api on port 3000
   ```

---

## Production Deployment Checklist

- **Required Credentials**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `GEMINI_API_KEY` (server-side only). Never prefix `GEMINI_API_KEY` or `SUPABASE_SERVICE_ROLE_KEY` with `VITE_` or `NEXT_PUBLIC_`.
- **Database & Storage**: Ensure migrations `0001`–`0010` are applied in order and that the `business-documents` storage bucket remains **private** (`public = false`).
- **Supabase Auth Redirects**: Register your production domain `/onboarding` and `/reset-password` callback URLs in Supabase Dashboard → Authentication → URL Configuration.
- **Process Startup**: Run `npm run build` followed by `NODE_ENV=production npm start` with `PORT=3000`.

---

## Known Boundaries & Manual Scope

- **Scanned PDF OCR**: `pdfjs-dist` extracts digital text layers cleanly; image-only scanned PDFs are detected and surfaced for manual review rather than guessed via OCR.
- **Inbound & Outbound Email**: Email orders are ingested via manual submission (`POST /api/organizations/:id/documents/email`) rather than automated OAuth inbox polling. Post-approval order confirmation generates structured email drafts for manual review/copy rather than autonomous outbound SMTP delivery.
- **Organization Invitations**: `organization_invitations` schema and RLS policies exist in migration `0003`; automated invitation email delivery is not wired in this build.
