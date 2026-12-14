import type {
  CreateOrderInput,
  Order,
  OrderDetailPayload,
  OrderSource,
  OrderStatus,
  PaginatedResult,
  TransitionOrderInput,
  UpdateDraftOrderInput,
} from '../types';
import { authorizedApiFetch } from './apiClient';

export const orderService = {
  async listOrders(params: {
    accessToken: string;
    organizationId: string;
    search?: string;
    status?: 'All' | OrderStatus;
    source?: 'All' | OrderSource;
    customerId?: string;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<PaginatedResult<Order>> {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.status && params.status !== 'All') query.set('status', params.status);
    if (params.source && params.source !== 'All') query.set('source', params.source);
    if (params.customerId) query.set('customerId', params.customerId);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));

    return authorizedApiFetch<PaginatedResult<Order>>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/orders?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async getOrderDetail(params: {
    accessToken: string;
    organizationId: string;
    orderId: string;
    signal?: AbortSignal;
  }): Promise<OrderDetailPayload> {
    return authorizedApiFetch<OrderDetailPayload>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/orders/${encodeURIComponent(params.orderId)}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async createOrder(params: {
    accessToken: string;
    organizationId: string;
    input: CreateOrderInput;
  }): Promise<Order> {
    const res = await authorizedApiFetch<{ order: Order }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/orders`,
      accessToken: params.accessToken,
      method: 'POST',
      body: params.input,
    });
    return res.order;
  },

  async updateDraftOrder(params: {
    accessToken: string;
    organizationId: string;
    orderId: string;
    input: UpdateDraftOrderInput;
  }): Promise<Order> {
    const res = await authorizedApiFetch<{ order: Order }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/orders/${encodeURIComponent(params.orderId)}`,
      accessToken: params.accessToken,
      method: 'PATCH',
      body: params.input,
    });
    return res.order;
  },

  async transitionOrderStatus(params: {
    accessToken: string;
    organizationId: string;
    orderId: string;
    input: TransitionOrderInput;
  }): Promise<Order> {
    const res = await authorizedApiFetch<{ order: Order }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/orders/${encodeURIComponent(params.orderId)}/transition`,
      accessToken: params.accessToken,
      method: 'POST',
      body: params.input,
    });
    return res.order;
  },
};
