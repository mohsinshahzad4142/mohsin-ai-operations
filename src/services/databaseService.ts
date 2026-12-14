import type { IDatabaseService, ServiceCallResult } from '../types';

export class DatabaseServiceContract implements IDatabaseService {
  readonly metadata = {
    serviceName: 'Persistent Operations Database',
    status: 'contract-ready' as const,
    targetPhase: 'Part 2' as const,
    description:
      'Persistence interface for orders, customer accounts, inventory ledgers, and audit trails.',
  };

  async checkConnection(): Promise<ServiceCallResult<{ connected: boolean }>> {
    return {
      implemented: false,
      status: 'not_implemented',
      message: 'Database persistence is not provisioned in Part 1 (demo data mode active).',
    };
  }

  async listCollection<T>(_collectionName: string): Promise<ServiceCallResult<T[]>> {
    return {
      implemented: false,
      status: 'not_implemented',
      message: 'Collection queries will connect to the provisioned backend store in Part 2.',
    };
  }
}
