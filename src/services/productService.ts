import type {
  CreateProductInput,
  PaginatedResult,
  Product,
  ProductDetailPayload,
  UpdateProductInput,
} from '../types';
import { authorizedApiFetch } from './apiClient';

export const productService = {
  async listProducts(params: {
    accessToken: string;
    organizationId: string;
    search?: string;
    category?: string;
    status?: 'active' | 'inactive' | 'all';
    lowStockOnly?: boolean;
    page?: number;
    pageSize?: number;
    signal?: AbortSignal;
  }): Promise<PaginatedResult<Product>> {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.category && params.category !== 'All') query.set('category', params.category);
    if (params.status) query.set('status', params.status);
    if (params.lowStockOnly) query.set('lowStockOnly', 'true');
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));

    return authorizedApiFetch<PaginatedResult<Product>>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/products?${query.toString()}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async getProductDetail(params: {
    accessToken: string;
    organizationId: string;
    productId: string;
    signal?: AbortSignal;
  }): Promise<ProductDetailPayload> {
    return authorizedApiFetch<ProductDetailPayload>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/products/${encodeURIComponent(params.productId)}`,
      accessToken: params.accessToken,
      signal: params.signal,
    });
  },

  async createProduct(params: {
    accessToken: string;
    organizationId: string;
    input: CreateProductInput;
  }): Promise<{ product: Product; warning?: string }> {
    return authorizedApiFetch<{ product: Product; warning?: string }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/products`,
      accessToken: params.accessToken,
      method: 'POST',
      body: params.input,
    });
  },

  async updateProduct(params: {
    accessToken: string;
    organizationId: string;
    productId: string;
    input: UpdateProductInput;
  }): Promise<Product> {
    const res = await authorizedApiFetch<{ product: Product }>({
      path: `/api/organizations/${encodeURIComponent(params.organizationId)}/products/${encodeURIComponent(params.productId)}`,
      accessToken: params.accessToken,
      method: 'PATCH',
      body: params.input,
    });
    return res.product;
  },
};
