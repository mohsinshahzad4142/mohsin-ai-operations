import { randomUUID } from 'node:crypto';
import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';
import { getServerConfig } from './config.ts';
import type { RequestWithAuth } from './middleware/authMiddleware.ts';
import { createAiRouter } from './routes/aiRouter.ts';
import { createAnalyticsRouter } from './routes/analyticsRouter.ts';
import { createApprovalsRouter } from './routes/approvalsRouter.ts';
import { createAuditRouter } from './routes/auditRouter.ts';
import { createCustomersRouter } from './routes/customersRouter.ts';
import { createDashboardRouter } from './routes/dashboardRouter.ts';
import { createDocumentsRouter } from './routes/documentsRouter.ts';
import { createHealthRouter } from './routes/healthRouter.ts';
import { createInventoryRouter } from './routes/inventoryRouter.ts';
import { createOrdersRouter } from './routes/ordersRouter.ts';
import { createOrganizationRouter } from './routes/organizationRouter.ts';
import { createProductsRouter } from './routes/productsRouter.ts';
import { createValidationRouter } from './routes/validationRouter.ts';

export function createServerApp(): Express {
  const app = express();
  const config = getServerConfig();

  app.disable('x-powered-by');

  app.use((req: RequestWithAuth, res: Response, next: NextFunction) => {
    const incomingId = req.headers['x-request-id'];
    const correlationId =
      typeof incomingId === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incomingId.trim())
        ? incomingId.trim()
        : randomUUID();
    req.correlationId = correlationId;
    res.setHeader('X-Request-Id', correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (config.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const statusValue =
      err instanceof SyntaxError ? (err as unknown as { status?: unknown }).status : undefined;
    if (statusValue === 400) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request payload.',
      });
      return;
    }
    next(err);
  });

  app.use('/api', createHealthRouter());
  app.use('/api', createOrganizationRouter());
  app.use('/api', createDashboardRouter());
  app.use('/api', createCustomersRouter());
  app.use('/api', createProductsRouter());
  app.use('/api', createInventoryRouter());
  app.use('/api', createOrdersRouter());
  app.use('/api', createAiRouter());
  app.use('/api', createDocumentsRouter());
  app.use('/api', createValidationRouter());
  app.use('/api', createApprovalsRouter());
  app.use('/api', createAnalyticsRouter());
  app.use('/api', createAuditRouter());

  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: 'An unexpected server error occurred.',
    });
  });

  return app;
}
