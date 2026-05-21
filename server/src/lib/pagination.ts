import type { PaginationMeta, PaginatedResponse } from '@shared/types';

export function makePagination(page: number, pageSize: number, total: number): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: pageSize > 0 ? Math.ceil(total / pageSize) : 0,
  };
}

export function paginated<T>(data: T[], page: number, pageSize: number, total: number): PaginatedResponse<T> {
  return { data, pagination: makePagination(page, pageSize, total) };
}
