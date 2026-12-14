import { authService } from './authService';
import { DatabaseServiceContract } from './databaseService';
import { DocumentProcessingServiceContract } from './documentProcessingService';
import { EmailProcessingServiceContract } from './emailProcessingService';
import { GeminiAiServiceContract } from './geminiAiService';
import type { ServiceContractMetadata } from '../types';

export const serviceRegistry = {
  geminiAi: new GeminiAiServiceContract(),
  database: new DatabaseServiceContract(),
  auth: authService,
  documentProcessing: new DocumentProcessingServiceContract(),
  emailProcessing: new EmailProcessingServiceContract(),
};

export function listServiceContracts(): ServiceContractMetadata[] {
  return [
    serviceRegistry.geminiAi.metadata,
    serviceRegistry.database.metadata,
    serviceRegistry.auth.metadata,
    serviceRegistry.documentProcessing.metadata,
    serviceRegistry.emailProcessing.metadata,
  ];
}
