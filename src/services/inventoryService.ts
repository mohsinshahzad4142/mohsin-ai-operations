import type {
  AdjustInventoryInput,
  InventoryTransaction,
  InventoryTransactionType,
  PaginatedResult,
  Product,
} from '../types';
import { authorizedApiFetch } from './apiClient';

export const inventoryService = {
  async listTransactions(params: {
    accessToken: string;
    organizationId: string;
    productId?: string;
    transactionType?: 'All' | InventoryTransactionType;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<PaginatedResult<InventoryTransaction>> {
    const query = new URLSearchParams();
    if (params.productId) query.set('productId', params.productId);
    if (params.transactionType && params.transactionType !== 'All') {
      query.set('transactionType', params.transactionType);
    }
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));

    return authorizedApiFetch<PaginatedResult<InventoryTransaction>>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/inventory/transactions?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async adjustInventory(params: {
    accessToken: string;
    organizationId: string;
    input: AdjustInventoryInput;
  }): Promise<Product> {
    const res = await authorizedApiFetch<{ product: Product }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/inventory/adjust`,
      accessToken: params.accessToken,
      method: 'POST',
      body: params.input,
    });
    return res.product;
  },
};
