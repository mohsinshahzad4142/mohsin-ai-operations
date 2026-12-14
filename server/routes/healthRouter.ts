import { Router } from 'express';
import { isEmailProviderConfigured } from '../automation/emailConfirmationService.ts';
import { getServerConfig } from '../config.ts';

export function createHealthRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const config = getServerConfig();
    res.json({
      service: 'mohsin-ai-operations',
      phase: 'part-10-production-ready',
      status: 'ok',
      environment: config.nodeEnv,
      timestamp: new Date().toISOString(),
    });
  });

  router.get('/foundation/readiness', (_req, res) => {
    const config = getServerConfig();
    const emailConfigured = isEmailProviderConfigured();
    res.json({
      phase: 'Part 10',
      mode: config.supabaseConfigured ? 'supabase-auth-enabled' : 'supabase-setup-required',
      integrations: {
        geminiAi: {
          configuredOnServer: config.hasGeminiApiKey,
          model: config.geminiModel,
          activeInPart5: config.hasGeminiApiKey,
          plannedPhase: 'Active',
        },
        database: {
          configuredOnServer: config.supabaseConfigured,
          activeInPart2: config.supabaseConfigured,
          plannedPhase: 'Active',
        },
        authentication: {
          configuredOnServer: config.supabaseConfigured,
          activeInPart2: config.supabaseConfigured,
          plannedPhase: 'Active',
        },
        documentProcessing: {
          activeInPart6: true,
          ocrSupported: false,
          storageBucket: config.documentStorageBucket,
          maxPdfUploadBytes: config.maxPdfUploadBytes,
          plannedPhase: 'Active (Text PDFs)',
        },
        emailProcessing: {
          activeInPart6: true,
          inboxSyncSupported: false,
          plannedPhase: 'Active (Manual Ingestion)',
        },
        validationWorkflows: {
          activeInPart7: true,
          plannedPhase: 'Active',
        },
        approvalsAutomation: {
          activeInPart8: true,
          emailDeliveryConfigured: emailConfigured,
          plannedPhase: 'Active',
        },
        analyticsAuditHardening: {
          activeInPart9: true,
          plannedPhase: 'Active',
        },
      },
    });
  });

  return router;
}
