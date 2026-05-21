// HTTP client used by the Electron main process to talk to the TypeStack server.
// Handles bearer auth + single-shot refresh on 401.

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  machineId: string;
}

export interface ActiveFontEntry {
  fontId: string;
  activatedAt: string;
  triggeredBy: 'manual' | 'auto' | 'collection';
  mode: 'temporary' | 'permanent';
  source: 'local' | 'adobe' | 'google' | 'system' | 'user-installed';
  filePath: string | null;
  familyName: string;
  subfamily: string | null;
}

export interface ActivationState {
  userId: string;
  activeFonts: ActiveFontEntry[];
  lastUpdatedAt: string | null;
}

export interface AutoActivationApplyResult {
  bundleId: string;
  appName: string | null;
  matchedRuleIds: string[];
  activated: string[];
  deactivated: string[];
  state: ActivationState;
}

export interface ApiClientOptions {
  baseUrl: string;
  onTokensRefreshed?: (tokens: { accessToken: string; refreshToken: string }) => void;
}

export class ApiClient {
  private session: SessionTokens | null = null;

  constructor(private opts: ApiClientOptions) {}

  setSession(session: SessionTokens | null): void {
    this.session = session;
  }

  private async refresh(): Promise<boolean> {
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
    this.opts.onTokensRefreshed?.({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
    });
    return true;
  }

  async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.session) headers.set('Authorization', `Bearer ${this.session.accessToken}`);
    if (init.body && !headers.has('Content-Type') && typeof init.body === 'string') {
      headers.set('Content-Type', 'application/json');
    }

    let res = await fetch(`${this.opts.baseUrl}${path}`, { ...init, headers });

    if (res.status === 401 && this.session) {
      const refreshed = await this.refresh();
      if (refreshed) {
        const retryHeaders = new Headers(init.headers);
        retryHeaders.set('Authorization', `Bearer ${this.session!.accessToken}`);
        if (init.body && !retryHeaders.has('Content-Type') && typeof init.body === 'string') {
          retryHeaders.set('Content-Type', 'application/json');
        }
        res = await fetch(`${this.opts.baseUrl}${path}`, { ...init, headers: retryHeaders });
      }
    }

    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  getActivationState(): Promise<ActivationState> {
    return this.request<ActivationState>('/activation/state');
  }

  syncActivation(opts: { clientVersion: string }): Promise<{
    state: ActivationState;
    syncedAt: string;
  }> {
    if (!this.session) throw new Error('not authenticated');
    return this.request('/activation/sync', {
      method: 'POST',
      body: JSON.stringify({
        machineId: this.session.machineId,
        clientVersion: opts.clientVersion,
        platform: process.platform,
      }),
    });
  }

  postAdobeScan(payload: {
    machineId: string;
    scannedAt?: string;
    fonts: Array<{
      localPath: string;
      familyName: string;
      subfamily: string | null;
      postscriptName: string | null;
      sourceId: string;
    }>;
  }): Promise<{
    scanned: number;
    registered: number;
    missingBinaries: string[];
    uploadUrl: string;
  }> {
    return this.request('/integrations/adobe/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  /**
   * Upload binaries for sourceIds the server reported as missingBinaries.
   * Each fieldname on the multipart form is the sourceId; the part body is the
   * font file. The server matches fieldname → sourceId to update file_path.
   */
  async postAdobeUpload(
    machineId: string,
    binaries: Array<{ sourceId: string; bytes: Uint8Array }>,
  ): Promise<{
    uploaded: Array<{ sourceId: string; filePath: string; format: string }>;
    failed: Array<{ sourceId: string; error: string }>;
  }> {
    const fd = new FormData();
    for (const b of binaries) {
      // FormData wants a Blob/File. Wrap the buffer in a Blob (Node 22 has it
      // built-in) so the fetch impl sends the correct multipart body.
      fd.append(b.sourceId, new Blob([b.bytes as unknown as ArrayBuffer]), b.sourceId);
    }
    // Don't set Content-Type — fetch will pick the right multipart boundary.
    return this.request(`/integrations/adobe/upload?machineId=${encodeURIComponent(machineId)}`, {
      method: 'POST',
      body: fd,
    });
  }

  postSystemScan(payload: {
    machineId: string;
    kind: 'system' | 'user-installed';
    scannedAt?: string;
    fonts: Array<{
      localPath: string;
      familyName: string;
      subfamily: string | null;
      postscriptName: string | null;
      sourceId: string;
    }>;
  }): Promise<{ scanned: number; registered: number }> {
    return this.request('/integrations/system/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  applyAutoActivation(input: {
    bundleId: string;
    appName?: string | null;
  }): Promise<AutoActivationApplyResult> {
    return this.request<AutoActivationApplyResult>('/activation/auto', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }
}
