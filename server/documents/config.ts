import { getServerConfig } from '../config.ts';

export interface DocumentProcessingConfig {
  storageBucket: string;
  maxPdfUploadBytes: number;
  maxPdfPages: number;
  maxAiConcurrentJobs: number;
  emailBodyMaxChars: number;
  extractionTimeoutMs: number;
}

export function getDocumentProcessingConfig(): DocumentProcessingConfig {
  const server = getServerConfig();
  return {
    storageBucket: server.documentStorageBucket,
    maxPdfUploadBytes: server.maxPdfUploadBytes,
    maxPdfPages: server.maxPdfPages,
    maxAiConcurrentJobs: server.maxAiConcurrentJobs,
    emailBodyMaxChars: 50_000,
    extractionTimeoutMs: server.geminiTimeoutMs,
  };
}
