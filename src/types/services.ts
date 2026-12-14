export type ServiceIntegrationStatus = 'server-active' | 'contract-ready' | 'not-configured';

export interface ServiceContractMetadata {
  serviceName: string;
  status: ServiceIntegrationStatus;
  targetPhase: 'Part 2' | 'Part 3' | 'Part 5' | 'Part 6' | 'Part 6+';
  description: string;
}

export interface ServiceCallResult<T> {
  implemented: boolean;
  status: 'ok' | 'not_implemented';
  message: string;
  data?: T;
}

export interface ExtractedOrderDraft {
  poNumber: string | null;
  customerName: string | null;
  requestedDeliveryDate: string | null;
  lineItems: Array<{
    rawDescription: string;
    matchedSku: string | null;
    quantity: number;
    unitPriceCents: number | null;
  }>;
  confidenceScore: number;
}

export interface IGeminiAiService {
  readonly metadata: ServiceContractMetadata;
  extractOrderFromText(rawText: string): Promise<ServiceCallResult<ExtractedOrderDraft>>;
  validateOrderAnomalies(orderId: string): Promise<ServiceCallResult<{ flags: string[] }>>;
}

export interface IDatabaseService {
  readonly metadata: ServiceContractMetadata;
  checkConnection(): Promise<ServiceCallResult<{ connected: boolean }>>;
  listCollection<T>(collectionName: string): Promise<ServiceCallResult<T[]>>;
}

export interface AuthenticatedSession {
  userId: string;
  email: string;
  role: 'admin' | 'operator' | 'approver';
  organizationId: string;
}

export interface IAuthService {
  readonly metadata: ServiceContractMetadata;
  getCurrentSession(): Promise<ServiceCallResult<AuthenticatedSession | null>>;
  signOut(): Promise<ServiceCallResult<void>>;
}

export interface ParsedDocumentOutput {
  fileName: string;
  mimeType: string;
  pageCount: number;
  extractedText: string;
}

export interface IDocumentProcessingService {
  readonly metadata: ServiceContractMetadata;
  parsePdfBuffer(fileName: string, sizeBytes: number): Promise<ServiceCallResult<ParsedDocumentOutput>>;
}

export interface InboundEmailMessage {
  messageId: string;
  fromAddress: string;
  subject: string;
  receivedAt: string;
  attachmentCount: number;
}

export interface IEmailProcessingService {
  readonly metadata: ServiceContractMetadata;
  fetchRecentPurchaseEmails(limit: number): Promise<ServiceCallResult<InboundEmailMessage[]>>;
}
