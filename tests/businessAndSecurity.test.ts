import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { createServerApp } from '../server/app.ts';
import { resolveEffectiveApprovalPermissions, buildDefaultApprovalPolicy } from '../server/automation/policyService.ts';
import { sanitizeAuditMetadata } from '../server/lib/auditService.ts';
import {
  parsePagination,
  sanitizeSearchFilter,
  validateCustomerCreateBody,
  validateInventoryAdjustmentBody,
  validateOrderPayloadBody,
  validateProductCreateBody,
} from '../server/lib/businessValidation.ts';
import { buildCsvDocument, sanitizeCsvCell, sanitizeExportFilename } from '../server/lib/csvExport.ts';
import { sanitizePublicErrorMessage } from '../server/lib/errorSanitizer.ts';
import { requireOrganizationRole, type RequestWithAuth } from '../server/middleware/authMiddleware.ts';
import { createStandardRateLimitMiddleware, SlidingWindowRateLimiter } from '../server/middleware/rateLimitMiddleware.ts';
import { createMockSupabaseClient } from './helpers/mockSupabase.ts';

const VALID_ORG_ID = '11111111-1111-4111-8111-111111111111';
const VALID_CUSTOMER_ID = '22222222-2222-4222-8222-222222222222';
const VALID_PRODUCT_ID = '33333333-3333-4333-8333-333333333333';

async function withTestServer(run: (baseUrl: string) => Promise<void>) {
  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

test('HTTP security headers, /api/health, /api/auth/status secret safety, malformed JSON, and auth guards', async () => {
  await withTestServer(async (baseUrl) => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.equal(healthRes.headers.get('cache-control'), 'no-store');
    assert.equal(healthRes.headers.get('x-powered-by'), null);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.service, 'mohsin-ai-operations');

    const authStatusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(authStatusRes.status, 200);
    const authStatusJson = (await authStatusRes.json()) as Record<string, unknown>;
    assert.equal('hasServiceRoleKey' in authStatusJson, false);
    assert.equal('serviceRoleKey' in authStatusJson, false);

    const malformedRes = await fetch(`${baseUrl}/api/organizations/${VALID_ORG_ID}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"badJson": ',
    });
    assert.equal(malformedRes.status, 400);
    const malformedBody = (await malformedRes.json()) as Record<string, unknown>;
    assert.equal(malformedBody.error, 'INVALID_JSON');

    const prevUrl = process.env.VITE_SUPABASE_URL;
    const prevKey = process.env.VITE_SUPABASE_ANON_KEY;
    process.env.VITE_SUPABASE_URL = 'https://example-unit-test.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-test-key-value';
    try {
      const unauthOrders = await fetch(`${baseUrl}/api/organizations/${VALID_ORG_ID}/orders`);
      assert.equal(unauthOrders.status, 401);
      const unauthJson = (await unauthOrders.json()) as Record<string, unknown>;
      assert.equal(unauthJson.error, 'UNAUTHORIZED');
    } finally {
      if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
      else process.env.VITE_SUPABASE_ANON_KEY = prevKey;
    }

    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
  });
});

test('requireOrganizationRole enforces UUID format, cross-tenant membership, and role hierarchy', async () => {
  const middleware = requireOrganizationRole(['Owner', 'Admin']);

  const runMiddleware = (req: Partial<RequestWithAuth>) =>
    new Promise<{ status: number; body?: unknown; nextCalled: boolean }>((resolve) => {
      let nextCalled = false;
      const res = {
        statusCode: 200,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(payload: unknown) {
          resolve({ status: this.statusCode, body: payload, nextCalled: false });
          return this;
        },
      };
      void middleware(req as RequestWithAuth, res as never, () => {
        nextCalled = true;
        resolve({ status: 200, nextCalled });
      });
    });

  const badUuidResult = await runMiddleware({
    params: { organizationId: 'not-a-uuid' },
    authContext: {
      user: { id: 'user-1' } as never,
      accessToken: 'tok',
      supabase: createMockSupabaseClient({}),
    },
  });
  assert.equal(badUuidResult.status, 400);

  const nonMemberResult = await runMiddleware({
    params: { organizationId: VALID_ORG_ID },
    authContext: {
      user: { id: 'user-1' } as never,
      accessToken: 'tok',
      supabase: createMockSupabaseClient({
        tables: { organization_members: [] },
      }),
    },
  });
  assert.equal(nonMemberResult.status, 403);
  assert.equal((nonMemberResult.body as Record<string, unknown>).error, 'FORBIDDEN_CROSS_TENANT');

  const memberInsufficientRole = await runMiddleware({
    params: { organizationId: VALID_ORG_ID },
    authContext: {
      user: { id: 'user-1' } as never,
      accessToken: 'tok',
      supabase: createMockSupabaseClient({
        tables: {
          organization_members: [
            { organization_id: VALID_ORG_ID, user_id: 'user-1', role: 'Member' },
          ],
        },
      }),
    },
  });
  assert.equal(memberInsufficientRole.status, 403);
  assert.equal((memberInsufficientRole.body as Record<string, unknown>).error, 'INSUFFICIENT_ROLE');

  const adminReq: Partial<RequestWithAuth> = {
    params: { organizationId: VALID_ORG_ID },
    authContext: {
      user: { id: 'user-1' } as never,
      accessToken: 'tok',
      supabase: createMockSupabaseClient({
        tables: {
          organization_members: [
            { organization_id: VALID_ORG_ID, user_id: 'user-1', role: 'Admin' },
          ],
        },
      }),
    },
  };
  const adminOk = await runMiddleware(adminReq);
  assert.equal(adminOk.nextCalled, true);
  assert.equal(adminReq.orgRole, 'Admin');
});

test('Business validation prevents invalid customers, negative inventory, and bad order totals', () => {
  assert.equal(parsePagination({ page: '-5', pageSize: '999' }).pageSize, 20);
  assert.equal(sanitizeSearchFilter('ACME, (test)%_*'), 'ACME test');

  const badCustomer = validateCustomerCreateBody({
    customerCode: 'C-1',
    companyName: 'A',
    email: 'not-an-email',
  });
  assert.ok(badCustomer.error);

  const goodCustomer = validateCustomerCreateBody({
    customerCode: 'CUST-100',
    companyName: 'Northstar Logistics',
    email: 'ops@northstar.example',
  });
  assert.equal(goodCustomer.error, undefined);
  assert.equal(goodCustomer.data?.customer_code, 'CUST-100');

  const badProduct = validateProductCreateBody({
    sku: 'SKU-1',
    name: 'Pallet Wrap',
    sellingPrice: -5,
    stockQuantity: 10,
  });
  assert.ok(badProduct.error);

  const badStockIn = validateInventoryAdjustmentBody({
    productId: VALID_PRODUCT_ID,
    transactionType: 'Stock In',
    quantityDelta: -4,
    reason: 'Invalid negative stock in',
  });
  assert.ok(badStockIn.error);

  const excessDiscountOrder = validateOrderPayloadBody(
    {
      customerId: VALID_CUSTOMER_ID,
      status: 'Pending',
      source: 'Manual',
      discountAmount: 250,
      items: [{ productId: VALID_PRODUCT_ID, quantity: 2, unitPrice: 50, discount: 0 }],
    },
    { requireStatusAndSource: true }
  );
  assert.match(excessDiscountOrder.error ?? '', /cannot exceed order subtotal/i);

  const validOrder = validateOrderPayloadBody(
    {
      customerId: VALID_CUSTOMER_ID,
      status: 'Confirmed', // Should be rejected on create because new orders must be Draft or Pending
      source: 'Manual',
      items: [{ productId: VALID_PRODUCT_ID, quantity: 2, unitPrice: 50, discount: 0 }],
    },
    { requireStatusAndSource: true }
  );
  assert.match(validOrder.error ?? '', /Draft or Pending/i);
});

test('CSV export neutralizes formula injection and sanitizes filenames; audit & error sanitizers redact secrets', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(sanitizeCsvCell('+SUM(A1:A2)'), `"'${'+SUM(A1:A2)'}"`);
  assert.equal(sanitizeCsvCell(' @evil'), `"' @evil"`);
  assert.equal(sanitizeExportFilename('../../../../etc/passwd.csv'), 'etc-passwd.csv');

  const doc = buildCsvDocument(['Name', 'Note'], [['Acme', '=1+1']]);
  assert.equal(doc, `Name,Note\r\nAcme,"'=1+1"`);

  assert.equal(
    sanitizePublicErrorMessage({ message: 'password=secret123 leaked' }, 'Safe fallback'),
    'Safe fallback'
  );
  assert.equal(
    sanitizePublicErrorMessage({ code: '42P01', message: 'relation "orders" missing' }, 'Safe fallback'),
    'Safe fallback'
  );
  assert.equal(
    sanitizePublicErrorMessage({ code: 'P0001', message: 'Insufficient available stock for SKU-1' }, 'Fallback'),
    'Insufficient available stock for SKU-1'
  );

  const sanitizedMeta = sanitizeAuditMetadata({
    email_body: 'Sensitive customer email body',
    apiKey: 'secret-value',
    note: 'Contacted alice.buyer@acme.com with Bearer tok_123456',
  });
  assert.equal(sanitizedMeta.email_body, '[REDACTED]');
  assert.equal(sanitizedMeta.apiKey, '[REDACTED]');
  assert.equal(String(sanitizedMeta.note).includes('tok_123456'), false);
  assert.equal(String(sanitizedMeta.note).includes('alice.buyer@'), false);
  assert.match(String(sanitizedMeta.note), /al\*\*\*@acme\.com/);
});

test('Rate limiter blocks over-threshold requests with 429 and approval policy aligns edit/approve roles', () => {
  const limiter = new SlidingWindowRateLimiter({ windowMs: 60_000, getLimit: () => 2 });
  assert.equal(limiter.check('user:org', 1000).allowed, true);
  assert.equal(limiter.check('user:org', 1500).allowed, true);
  const blocked = limiter.check('user:org', 2000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  const mw = createStandardRateLimitMiddleware({ limitPerMinute: 1, errorCode: 'CUSTOM_LIMIT' });
  let status = 200;
  let body: Record<string, unknown> = {};
  const res = {
    setHeader() {},
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      body = payload;
      return this;
    },
  };
  let nextCalls = 0;
  const req = { ip: '127.0.0.1', baseUrl: '/api', path: '/test' } as RequestWithAuth;
  mw(req, res as never, () => {
    nextCalls += 1;
  });
  assert.equal(nextCalls, 1);
  mw(req, res as never, () => {
    nextCalls += 1;
  });
  assert.equal(status, 429);
  assert.equal(body.error, 'CUSTOM_LIMIT');

  const policy = buildDefaultApprovalPolicy(VALID_ORG_ID);
  policy.allow_manager_approval = false;
  const managerPerms = resolveEffectiveApprovalPermissions('Manager', policy);
  assert.equal(managerPerms.canApproveOrReject, false);
  assert.equal(managerPerms.canEditProposals, false);
  assert.equal(managerPerms.canExecuteAutomation, false);
  assert.equal(managerPerms.canSubmitProposals, true);
});
