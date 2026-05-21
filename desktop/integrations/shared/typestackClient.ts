/**
 * Skinny TypeScript client used by every integration plugin (Adobe UXP, Figma
 * plugin, anything else). Keeps the auth + refresh handshake in one place so
 * each integration is just UI on top of this.
 *
 * Designed to be vendor-neutral — uses `fetch` (available in UXP 7+ and Figma
 * plugins) and no platform-specific APIs. Storage is pluggable so each host
 * environment can hand us its own persistence (UXP local storage, figma.clientStorage).
 */

export interface Session {
  accessToken: string;
  refreshToken: string;
  machineId: string;
}

export interface SessionStore {
  read(): Promise<Session | null>;
  write(session: Session | null): Promise<void>;
}

export interface TypestackClientOptions {
  baseUrl: string;
  store: SessionStore;
  /** Optional UA tag — useful for distinguishing integrations server-side. */
  userAgent?: string;
}

export class TypestackClient {
  private session: Session | null = null;

  constructor(private opts: TypestackClientOptions) {}

  async load(): Promise<void> {
    this.session = await this.opts.store.read();
  }

  isAuthenticated(): boolean {
    return !!this.session;
  }

  async login(email: string, password: string, machineId: string): Promise<void> {
    const res = await fetch(`${this.opts.baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, machineId }),
    });
    if (!res.ok) throw new Error(`Login failed: ${res.status}`);
    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    this.session = { accessToken: data.accessToken, refreshToken: data.refreshToken, machineId };
    await this.opts.store.write(this.session);
  }

  async logout(): Promise<void> {
    this.session = null;
    await this.opts.store.write(null);
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.session) throw new Error('Not authenticated');
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.session.accessToken}`);
    if (this.opts.userAgent) headers.set('X-Integration-Client', this.opts.userAgent);
    if (init.body && !headers.has('Content-Type') && typeof init.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }
    let res = await fetch(`${this.opts.baseUrl}${path}`, { ...init, headers });
    if (res.status === 401) {
      const refreshed = await this.tryRefresh();
      if (refreshed) {
        const retry = new Headers(init.headers);
        retry.set('Authorization', `Bearer ${this.session!.accessToken}`);
        res = await fetch(`${this.opts.baseUrl}${path}`, { ...init, headers: retry });
      }
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<T>;
  }

  private async tryRefresh(): Promise<boolean> {
    if (!this.session) return false;
    const res = await fetch(`${this.opts.baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        refreshToken: this.session.refreshToken,
        machineId: this.session.machineId,
      }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    this.session = {
      ...this.session,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    };
    await this.opts.store.write(this.session);
    return true;
  }

  // ---- thin convenience wrappers used by integration UIs ----

  listLibraries(): Promise<{ data: unknown[] }> {
    return this.request('/collections');
  }

  listFavorites(): Promise<{ data: string[] }> {
    return this.request('/favorites');
  }

  resolveMissing(names: string[]): Promise<{ data: unknown[] }> {
    return this.request('/missing-fonts/resolve', {
      method: 'POST',
      body: JSON.stringify({ names }),
    });
  }
}
