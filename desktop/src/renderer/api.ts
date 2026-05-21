import { useAppStore } from './store';
import type {
  ActivationState,
  AuthTokens,
  Collection,
  Font,
  FontSource,
  PaginatedResponse,
} from '@shared/types';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { serverUrl, accessToken } = useAppStore.getState();
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('Content-Type') && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${serverUrl}${path}`, { ...init, headers });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export async function login(email: string, password: string): Promise<AuthTokens> {
  const { machineId, serverUrl } = useAppStore.getState();
  const res = await fetch(`${serverUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, machineId }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'Login failed');
  }
  return (await res.json()) as AuthTokens;
}

export function listCollections(): Promise<{ data: Collection[] }> {
  return request('/collections');
}

export function getActivationState(): Promise<ActivationState> {
  return request('/activation/state');
}

export function activateCollection(id: string, appName?: string): Promise<unknown> {
  return request(`/collections/${id}/activate`, {
    method: 'POST',
    body: JSON.stringify({ appName: appName ?? null }),
  });
}

export function deactivateCollection(id: string): Promise<unknown> {
  return request(`/collections/${id}/deactivate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function deactivateFonts(fontIds: string[]): Promise<unknown> {
  return request('/activation/deactivate', {
    method: 'POST',
    body: JSON.stringify({ fontIds }),
  });
}

export function activateFonts(fontIds: string[]): Promise<unknown> {
  return request('/activation/activate', {
    method: 'POST',
    body: JSON.stringify({ fontIds }),
  });
}

export function listFonts(opts: {
  page?: number;
  pageSize?: number;
  source?: FontSource;
  search?: string;
}): Promise<PaginatedResponse<Font>> {
  const qs = new URLSearchParams();
  if (opts.page) qs.set('page', String(opts.page));
  if (opts.pageSize) qs.set('pageSize', String(opts.pageSize));
  if (opts.source) qs.set('source', opts.source);
  if (opts.search) qs.set('search', opts.search);
  return request(`/fonts?${qs.toString()}`);
}
