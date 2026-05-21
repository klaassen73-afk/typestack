import type { ActivationState } from '@shared/types';

declare global {
  interface Window {
    typestack: {
      getVersion: () => Promise<string>;
      getServerUrl: () => Promise<string>;
      setSession: (
        session: { accessToken: string; refreshToken: string; machineId: string } | null,
      ) => Promise<void>;
      syncNow: () => Promise<void>;
      scanAdobe: () => Promise<void>;
      bridgeStatus: () => Promise<{ available: boolean }>;
      openExternal: (url: string) => Promise<void>;
      collectFontsToDesktop: (
        opts: { fontIds: string[]; folderName?: string },
      ) => Promise<{
        folder: string;
        copied: number;
        failed: Array<{ fontId: string; reason: string }>;
      }>;
      onActivationState: (cb: (state: ActivationState) => void) => () => void;
      onTokensRefreshed: (
        cb: (tokens: { accessToken: string; refreshToken: string }) => void,
      ) => () => void;
      onFrontmostApp: (cb: (info: { appName?: string; bundleId?: string }) => void) => () => void;
      onUpdateAvailable: (cb: (info: unknown) => void) => () => void;
    };
  }
}

export {};
