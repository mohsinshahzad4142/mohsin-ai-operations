import type { IDocumentProcessingService, ParsedDocumentOutput, ServiceCallResult } from '../types';

export class DocumentProcessingServiceContract implements IDocumentProcessingService {
  readonly metadata = {
    serviceName: 'PDF & Document Processing',
    status: 'server-active' as const,
    targetPhase: 'Part 6' as const,
    description:
      'Server-side PDF upload validation, private storage, page-aware text extraction, and Gemini structuring.',
  };

  async parsePdfBuffer(
    _fileName: string,
    _sizeBytes: number
  ): Promise<ServiceCallResult<ParsedDocumentOutput>> {
    return {
      implemented: true,
      status: 'ok',
      message: 'Use documentsService.uploadPdf() with an authenticated organization context.',
    };
  }
}
