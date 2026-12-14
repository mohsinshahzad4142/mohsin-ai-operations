import type { IEmailProcessingService, InboundEmailMessage, ServiceCallResult } from '../types';

export class EmailProcessingServiceContract implements IEmailProcessingService {
  readonly metadata = {
    serviceName: 'Email Content Ingestion',
    status: 'server-active' as const,
    targetPhase: 'Part 6' as const,
    description:
      'Authenticated manual email order ingestion and Gemini extraction (automatic inbox sync scheduled for Part 7+).',
  };

  async fetchRecentPurchaseEmails(
    _limit: number
  ): Promise<ServiceCallResult<InboundEmailMessage[]>> {
    return {
      implemented: true,
      status: 'ok',
      message: 'Use documentsService.ingestEmail() to submit pasted email orders for extraction.',
    };
  }
}
