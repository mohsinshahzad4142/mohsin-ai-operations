import type { ExtractedOrderDraft, IGeminiAiService, ServiceCallResult } from '../types';

export class GeminiAiServiceContract implements IGeminiAiService {
  readonly metadata = {
    serviceName: 'Gemini AI Intelligence Engine',
    status: 'server-active' as const,
    targetPhase: 'Part 5' as const,
    description:
      'Server-side @google/genai engine powering structured business analysis and order intent proposals via /api/organizations/:organizationId/ai/*.',
  };

  async extractOrderFromText(_rawText: string): Promise<ServiceCallResult<ExtractedOrderDraft>> {
    return {
      implemented: true,
      status: 'ok',
      message: 'Use aiService.extractOrderIntent() with an authenticated organization context.',
    };
  }

  async validateOrderAnomalies(_orderId: string): Promise<ServiceCallResult<{ flags: string[] }>> {
    return {
      implemented: false,
      status: 'not_implemented',
      message: 'Automated workflow anomaly validation is scheduled for Part 6+.',
    };
  }
}
