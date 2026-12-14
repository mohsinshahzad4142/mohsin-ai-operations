import type {
  CreateCustomerInput,
  Customer,
  CustomerDetailPayload,
  PaginatedResult,
  UpdateCustomerInput,
} from '../types';
import { authorizedApiFetch } from './apiClient';

export const customerService = {
  async listCustomers(params: {
    accessToken: string;
    organizationId: string;
    search?: string;
    archived?: 'active' | 'archived' | 'all';
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<PaginatedResult<Customer>> {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.archived) query.set('archived', params.archived);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));

    return authorizedApiFetch<PaginatedResult<Customer>>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/customers?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async getCustomerDetail(params: {
    accessToken: string;
    organizationId: string;
    customerId: string;
    signal?: AbortSignal;
  }): Promise<CustomerDetailPayload> {
    return authorizedApiFetch<CustomerDetailPayload>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/customers/${encodeURIComponent(params.customerId)}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async createCustomer(params: {
    accessToken: string;
    organizationId: string;
    input: CreateCustomerInput;
  }): Promise<Customer> {
    const res = await authorizedApiFetch<{ customer: Customer }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/customers`,
      accessToken: params.accessToken,
      method: 'POST',
      body: params.input,
    });
    return res.customer;
  },

  async updateCustomer(params: {
    accessToken: string;
    organizationId: string;
    customerId: string;
    input: UpdateCustomerInput;
  }): Promise<Customer> {
    const res = await authorizedApiFetch<{ customer: Customer }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/customers/${encodeURIComponent(params.customerId)}`,
      accessToken: params.accessToken,
      method: 'PATCH',
      body: params.input,
    });
    return res.customer;
  },

  async deleteOrArchiveCustomer(params: {
    accessToken: string;
    organizationId: string;
    customerId: string;
    mode?: 'delete' | 'archive';
  }): Promise<{ deleted?: boolean; archived?: boolean; customer?: Customer }> {
    const suffix = params.mode === 'archive' ? '?mode=archive' : '';
    return authorizedApiFetch<{ deleted?: boolean; archived?: boolean; customer?: Customer }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/customers/${encodeURIComponent(params.customerId)}${suffix}`,
      accessToken: params.accessToken,
      method: 'DELETE',
    });
  },
};
