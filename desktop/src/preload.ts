import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';

// Whitelisted surface exposed to the renderer. Renderer must not be able to
// invoke arbitrary IPC channels — only the methods below.
const api = {
  getVersion: (): Promise<string> => ipcRenderer.invoke('app:version'),
  getServerUrl: (): Promise<string> => ipcRenderer.invoke('app:server-url'),

  setSession: (
    session: { accessToken: string; refreshToken: string; machineId: string } | null,
  ): Promise<void> => ipcRenderer.invoke('auth:set-session', session),

  syncNow: (): Promise<void> => ipcRenderer.invoke('sync:now'),
  scanAdobe: (): Promise<void> => ipcRenderer.invoke('adobe:scan'),
  resync: (): Promise<{ started: boolean; bridgeAvailable: boolean }> =>
    ipcRenderer.invoke('app:resync'),
  onResyncComplete: (cb: () => void): (() => void) => {
    const handler = (): void => cb();
    ipcRenderer.on('app:resync-complete', handler);
    return () => ipcRenderer.off('app:resync-complete', handler);
  },
  bridgeStatus: (): Promise<{ available: boolean }> => ipcRenderer.invoke('bridge:status'),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:open-external', url),

  onActivationState: (cb: (state: unknown) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, state: unknown): void => cb(state);
    ipcRenderer.on('activation:state', handler);
    return () => ipcRenderer.off('activation:state', handler);
  },

  onTokensRefreshed: (
    cb: (tokens: { accessToken: string; refreshToken: string }) => void,
  ): (() => void) => {
    const handler = (_e: IpcRendererEvent, tokens: unknown): void =>
      cb(tokens as { accessToken: string; refreshToken: string });
    ipcRenderer.on('auth:tokens-refreshed', handler);
    return () => ipcRenderer.off('auth:tokens-refreshed', handler);
  },

  onFrontmostApp: (
    cb: (info: { appName?: string; bundleId?: string }) => void,
  ): (() => void) => {
    const handler = (_e: IpcRendererEvent, info: unknown): void =>
      cb(info as { appName?: string; bundleId?: string });
    ipcRenderer.on('app:frontmost', handler);
    return () => ipcRenderer.off('app:frontmost', handler);
  },

  onUpdateAvailable: (cb: (info: unknown) => void): (() => void) => {
    const handler = (_e: IpcRendererEvent, info: unknown): void => cb(info);
    ipcRenderer.on('update:available', handler);
    return () => ipcRenderer.off('update:available', handler);
  },
};

contextBridge.exposeInMainWorld('typestack', api);

export type TypeStackApi = typeof api;
