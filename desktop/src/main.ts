import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { autoUpdater } from 'electron-updater';
import {
  SwiftBridge,
  BridgeMessage,
  BridgeAdobeScanFont,
  BridgeSystemFontEntry,
} from './bridge';
import { ApiClient, ActivationState, ActiveFontEntry, SessionTokens } from './serverClient';

const POLL_INTERVAL_MS = 60_000;
const AUTO_DEBOUNCE_MS = 500;
const APP_VERSION = '0.1.0';
const DEFAULT_SERVER_URL = process.env.TYPESTACK_SERVER_URL ?? 'https://api.xxxspeedxxx.com/api';
// The Electron window now loads the actual web client so the UX matches 1:1.
// Defaults: dev → Vite dev server, prod → the same server serving the
// built bundle at root. Override via TYPESTACK_WEB_URL.
const isDev = !app.isPackaged;
// Default to the Vite dev server for now. For a real prod deploy, set
// TYPESTACK_WEB_URL to whatever serves the production web bundle (typically
// the same host as the API, since server/src/index.ts now serves the built
// /app/server/public bundle at root in production).
const WEB_URL = process.env.TYPESTACK_WEB_URL ?? 'https://typestack-web.vercel.app';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let bridge: SwiftBridge | null = null;
let api: ApiClient | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let lastActiveFonts: ActiveFontEntry[] = [];
let session: SessionTokens | null = null;
let watcherStarted = false;
let lastAutoBundleId: string | null = null;
let autoDebounceTimer: NodeJS.Timeout | null = null;
let pendingAuto: { bundleId: string; appName: string } | null = null;

const rendererUrl = WEB_URL;

const sessionFile = path.join(app.getPath('userData'), 'session.json');

function loadSession(): void {
  try {
    if (fs.existsSync(sessionFile)) {
      session = JSON.parse(fs.readFileSync(sessionFile, 'utf8')) as SessionTokens;
      api?.setSession(session);
    }
  } catch {
    // ignore
  }
}

function persistSession(): void {
  try {
    fs.mkdirSync(path.dirname(sessionFile), { recursive: true });
    if (session) fs.writeFileSync(sessionFile, JSON.stringify(session), { mode: 0o600 });
    else fs.rmSync(sessionFile, { force: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[main] persistSession failed', err);
  }
}

function resolveSplashPath(): string | null {
  const candidates = [
    path.join(__dirname, '..', 'build', 'splash.html'),  // dev
    path.join(process.resourcesPath, 'splash.html'),       // packaged
    path.join(__dirname, '..', '..', 'build', 'splash.html'),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function waitForServer(url: string, maxMs = 15_000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    try {
      const res = await fetch(url, { method: 'GET' });
      if (res.ok || res.status === 401) return true;
    } catch {
      // server not up yet
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

async function createMainWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 960,
    height: 720,
    show: false,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#0A0A0A',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.on('close', (e) => {
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  // 1) Load the local brand splash immediately so the user sees something
  //    instead of a blank window while the web URL is reachable.
  const splash = resolveSplashPath();
  if (splash) {
    await mainWindow.loadFile(splash);
  }
  mainWindow.show();

  // 2) Wait until the web origin is actually serving, then swap in the real UI.
  void (async () => {
    const ok = await waitForServer(rendererUrl);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!ok) {
      // eslint-disable-next-line no-console
      console.warn(`[main] web URL ${rendererUrl} didn't respond after 15s — loading anyway`);
    }
    try {
      await mainWindow.loadURL(rendererUrl);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[main] failed to load web URL', err);
    }
  })();
}

function buildTrayMenu(state: { activeCount: number; lastSyncedAt: string | null; bridgeOk: boolean }): Menu {
  return Menu.buildFromTemplate([
    { label: 'TypeStack', enabled: false },
    { type: 'separator' },
    { label: `${state.activeCount} font${state.activeCount === 1 ? '' : 's'} active`, enabled: false },
    {
      label: state.lastSyncedAt
        ? `Last sync · ${new Date(state.lastSyncedAt).toLocaleTimeString()}`
        : 'Not yet synced',
      enabled: false,
    },
    { label: `CoreText bridge · ${state.bridgeOk ? 'ready' : 'unavailable'}`, enabled: false },
    { type: 'separator' },
    { label: 'Resync', accelerator: 'Cmd+R', click: () => void resyncAll() },
    { label: 'Activate last collection', click: () => void activateLastCollection() },
    { type: 'separator' },
    { label: 'Open TypeStack', accelerator: 'Cmd+O', click: () => mainWindow?.show() },
    { label: 'Settings…', accelerator: 'Cmd+,', click: () => mainWindow?.show() },
    { type: 'separator' },
    {
      label: 'Quit TypeStack',
      accelerator: 'Cmd+Q',
      click: () => {
        (app as unknown as { isQuitting?: boolean }).isQuitting = true;
        app.quit();
      },
    },
  ]);
}

function loadTrayIcon(): Electron.NativeImage {
  // Branded "A" mark — red on transparent so it reads in both light and dark
  // menu bars. The build/ folder ships alongside the app via extraResources.
  const candidates = [
    path.join(__dirname, '..', 'build', 'tray-icon@2x.png'),
    path.join(process.resourcesPath, 'tray-icon@2x.png'),
    path.join(__dirname, '..', '..', 'build', 'tray-icon@2x.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) {
        img.setTemplateImage(false); // brand red — don't let macOS tint it
        return img;
      }
    }
  }
  // eslint-disable-next-line no-console
  console.warn('[tray] icon not found, falling back to empty image');
  return nativeImage.createEmpty();
}

function loadAppIcon(): Electron.NativeImage | null {
  // Keyboard-key dock icon. Packaged builds already get this via the bundled
  // .icns (mac.icon in package.json); this is mainly so `npm start` / dev runs
  // also show the branded icon instead of the default Electron diamond.
  const candidates = [
    path.join(__dirname, '..', 'build', 'app-icon-1024.png'),
    path.join(process.resourcesPath, 'app-icon-1024.png'),
    path.join(__dirname, '..', '..', 'build', 'app-icon-1024.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }
  return null;
}

function applyDockIcon(): void {
  if (process.platform !== 'darwin' || !app.dock) return;
  const icon = loadAppIcon();
  if (icon) app.dock.setIcon(icon);
}

function createTray(): void {
  tray = new Tray(loadTrayIcon());
  tray.setToolTip('TypeStack');
  tray.setContextMenu(buildTrayMenu({ activeCount: 0, lastSyncedAt: null, bridgeOk: false }));
}

function updateTray(state: { activeCount: number; lastSyncedAt: string | null }): void {
  if (!tray) return;
  tray.setContextMenu(
    buildTrayMenu({ ...state, bridgeOk: bridge?.isAvailable() ?? false }),
  );
}

async function runPoll(): Promise<void> {
  if (!api || !session) return;
  try {
    const state = await api.getActivationState();
    applyActivationDiff(state);
    lastActiveFonts = state.activeFonts;
    updateTray({
      activeCount: state.activeFonts.length,
      lastSyncedAt: new Date().toISOString(),
    });
    mainWindow?.webContents.send('activation:state', state);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[poll] failed', err);
  }
}

function applyActivationDiff(state: ActivationState): void {
  if (!bridge) return;
  const previousById = new Map(lastActiveFonts.map((f) => [f.fontId, f]));
  const currentById = new Map(state.activeFonts.map((f) => [f.fontId, f]));

  // Newly activated, filterable: source !== 'adobe' (per project policy) AND filePath exists.
  const toActivate = state.activeFonts.filter(
    (f) =>
      !previousById.has(f.fontId)
      && f.source !== 'adobe'
      && f.source !== 'system'
      && f.source !== 'user-installed'
      && f.filePath,
  );
  if (toActivate.length > 0) {
    bridge.activate(toActivate.map((f) => f.filePath!));
  }

  const toDeactivate = lastActiveFonts.filter(
    (f) =>
      !currentById.has(f.fontId)
      && f.source !== 'adobe'
      && f.source !== 'system'
      && f.source !== 'user-installed'
      && f.filePath,
  );
  if (toDeactivate.length > 0) {
    bridge.deactivate(toDeactivate.map((f) => f.filePath!));
  }
}

async function activateLastCollection(): Promise<void> {
  // Stub for tray shortcut — phase 14 polish could remember the most recent
  // collection from server state and POST to /collections/:id/activate.
  mainWindow?.show();
}

function startPolling(): void {
  if (pollTimer) return;
  void runPoll();
  pollTimer = setInterval(() => void runPoll(), POLL_INTERVAL_MS);
}

function stopPolling(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

/**
 * Adobe Fonts sync. The Swift bridge already walked
 * ~/Library/.../livetype/.r/ and produced a list of {path, family, ...,
 * sourceId} entries. Two stages:
 *   1) POST /api/integrations/adobe/scan with metadata. Server upserts rows
 *      as source='adobe' and reports back which sourceIds it has no binary
 *      for yet.
 *   2) For each missing sourceId, read the binary off disk and upload it via
 *      POST /api/integrations/adobe/upload?machineId=...
 *
 * Note: Adobe binaries from the livetype cache have no extension; the server
 * sniffs magic bytes to decide between .ttf / .otf / .ttc / .woff / .woff2.
 */
async function handleAdobeScanResult(fonts: BridgeAdobeScanFont[]): Promise<void> {
  if (!api || !session) return;
  if (fonts.length === 0) {
    // eslint-disable-next-line no-console
    console.log('[adobe] scan returned 0 fonts — Adobe Creative Cloud cache is empty or missing');
    return;
  }

  const pathBySourceId = new Map(fonts.map((f) => [f.sourceId, f.path]));

  try {
    const scanRes = await api.postAdobeScan({
      machineId: session.machineId,
      scannedAt: new Date().toISOString(),
      fonts: fonts.map((f) => ({
        localPath: f.path,
        familyName: f.family,
        subfamily: f.subfamily,
        postscriptName: f.postscriptName,
        sourceId: f.sourceId,
      })),
    });
    // eslint-disable-next-line no-console
    console.log(
      `[adobe] scanned=${scanRes.scanned} registered=${scanRes.registered} missingBinaries=${scanRes.missingBinaries.length}`,
    );

    if (scanRes.missingBinaries.length === 0) return;

    // Upload binaries in batches of 50 so the multipart body stays reasonable.
    const batchSize = 50;
    let uploaded = 0;
    let failed = 0;
    for (let i = 0; i < scanRes.missingBinaries.length; i += batchSize) {
      const batchIds = scanRes.missingBinaries.slice(i, i + batchSize);
      const batch: Array<{ sourceId: string; bytes: Uint8Array }> = [];
      for (const sourceId of batchIds) {
        const filePath = pathBySourceId.get(sourceId);
        if (!filePath) continue;
        try {
          const bytes = await fsp.readFile(filePath);
          batch.push({ sourceId, bytes });
        } catch (err) {
          failed++;
          // eslint-disable-next-line no-console
          console.warn(`[adobe] read ${filePath} failed`, err);
        }
      }
      if (batch.length === 0) continue;
      try {
        const uploadRes = await api.postAdobeUpload(session.machineId, batch);
        uploaded += uploadRes.uploaded.length;
        failed += uploadRes.failed.length;
      } catch (err) {
        failed += batch.length;
        // eslint-disable-next-line no-console
        console.warn('[adobe] upload batch failed', err);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[adobe] uploaded=${uploaded} failed=${failed}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[adobe] scan post failed', err);
  }
}

function triggerAdobeScan(): void {
  if (!bridge?.isAvailable()) return;
  if (!session) return;
  bridge.scanAdobe();
}

/**
 * Receives the metadata for macOS system / user-installed fonts and posts it
 * to /api/integrations/system/scan. Metadata-only — no binary uploads since
 * these fonts live on every Mac (system) or on the user's local disk (Font
 * Book) and shouldn't be redistributed.
 */
async function handleSystemScanResult(
  kind: 'system' | 'user-installed',
  fonts: BridgeSystemFontEntry[],
): Promise<void> {
  if (!api || !session) return;
  if (fonts.length === 0) {
    // eslint-disable-next-line no-console
    console.log(`[${kind}] scan returned 0 fonts`);
    return;
  }
  try {
    const res = await api.postSystemScan({
      machineId: session.machineId,
      kind,
      scannedAt: new Date().toISOString(),
      fonts: fonts.map((f) => ({
        localPath: f.localPath,
        familyName: f.familyName,
        subfamily: f.subfamily,
        postscriptName: f.postscriptName,
        sourceId: f.sourceId,
      })),
    });
    // eslint-disable-next-line no-console
    console.log(`[${kind}] scanned=${res.scanned} registered=${res.registered}`);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn(`[${kind}] post failed`, err);
  }
}

function triggerSystemFontScans(): void {
  if (!bridge?.isAvailable()) return;
  if (!session) return;
  bridge.scanSystemFonts();
  bridge.scanUserFonts();
}

/** Comprehensive resync — used by both the tray "Resync" item and the toolbar button via IPC. */
async function resyncAll(): Promise<void> {
  if (!session || !api) return;
  try {
    await runPoll();
    if (bridge?.isAvailable()) {
      triggerAdobeScan();
      triggerSystemFontScans();
    }
    void api.syncActivation({ clientVersion: APP_VERSION });
    mainWindow?.webContents.send('app:resync-complete');
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[resync] failed', err);
  }
}

/**
 * Start the Swift NSWorkspace frontmost-app watcher once a session exists and
 * the bridge is up. The Swift side has no "stop" command exposed today, so the
 * watcher just keeps running until the bridge process exits — handleAppChanged
 * no-ops when there's no session, which covers logout.
 */
function maybeStartWatcher(): void {
  if (watcherStarted) return;
  if (!session) return;
  if (!bridge?.isAvailable()) return;
  const ok = bridge.watchFrontmostApp();
  if (ok) {
    watcherStarted = true;
    // eslint-disable-next-line no-console
    console.log('[auto] frontmost-app watcher started');
  }
}

function handleAppChanged(info: { bundleId: string; appName: string }): void {
  if (!session || !api) return;
  if (info.bundleId === lastAutoBundleId) return;
  pendingAuto = info;
  if (autoDebounceTimer) clearTimeout(autoDebounceTimer);
  autoDebounceTimer = setTimeout(() => void runPendingAuto(), AUTO_DEBOUNCE_MS);
}

async function runPendingAuto(): Promise<void> {
  autoDebounceTimer = null;
  const target = pendingAuto;
  pendingAuto = null;
  if (!api || !session || !target) return;
  if (target.bundleId === lastAutoBundleId) return;
  try {
    const res = await api.applyAutoActivation({
      bundleId: target.bundleId,
      appName: target.appName,
    });
    lastAutoBundleId = target.bundleId;
    applyActivationDiff(res.state);
    lastActiveFonts = res.state.activeFonts;
    updateTray({
      activeCount: res.state.activeFonts.length,
      lastSyncedAt: new Date().toISOString(),
    });
    mainWindow?.webContents.send('activation:state', res.state);
    // eslint-disable-next-line no-console
    console.log(
      `[auto] ${target.appName} (${target.bundleId}) → ${res.matchedRuleIds.length} rule(s), +${res.activated.length}/-${res.deactivated.length}`,
    );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[auto] apply failed', err);
  }
}

function registerIpc(): void {
  ipcMain.handle('app:version', () => APP_VERSION);
  ipcMain.handle('app:server-url', () => DEFAULT_SERVER_URL);

  ipcMain.handle(
    'auth:set-session',
    (_e, payload: SessionTokens | null) => {
      session = payload;
      api?.setSession(session);
      persistSession();
      if (session) {
        startPolling();
        void api?.syncActivation({ clientVersion: APP_VERSION });
        maybeStartWatcher();
        // One-shot scans on login; subsequent rescans are user-driven via the
        // Resync button / tray menu, which call resyncAll().
        triggerAdobeScan();
        triggerSystemFontScans();
      } else {
        stopPolling();
        lastAutoBundleId = null;
        pendingAuto = null;
        if (autoDebounceTimer) {
          clearTimeout(autoDebounceTimer);
          autoDebounceTimer = null;
        }
      }
    },
  );

  ipcMain.handle('sync:now', () => runPoll());
  ipcMain.handle('adobe:scan', () => {
    if (!bridge?.isAvailable()) {
      throw new Error('Swift bridge not available — build it via `npm run build:swift`');
    }
    if (!session) {
      throw new Error('not authenticated');
    }
    triggerAdobeScan();
    return { started: true };
  });
  /**
   * Comprehensive resync — what the user means when they hit "Resync" in the
   * window or "Sync now" in the tray. Polls activation state, kicks off the
   * Adobe Fonts cache scan, and posts the sync heartbeat. Renderer is expected
   * to invalidate its react-query caches independently.
   */
  ipcMain.handle('app:resync', async () => {
    if (!session || !api) throw new Error('not authenticated');
    await resyncAll();
    return { started: true, bridgeAvailable: bridge?.isAvailable() ?? false };
  });
  ipcMain.handle('bridge:status', () => ({
    available: bridge?.isAvailable() ?? false,
  }));
  ipcMain.handle('shell:open-external', async (_e, url: string) => {
    if (typeof url !== 'string') throw new Error('shell:open-external: url must be a string');
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('unsupported protocol');
    } catch (err) {
      throw new Error(`shell:open-external: invalid URL — ${err instanceof Error ? err.message : err}`);
    }
    await shell.openExternal(url);
  });

  ipcMain.handle('fonts:collect-to-desktop', async (
    _e,
    opts: { fontIds: string[]; folderName?: string },
  ) => {
    if (!session) throw new Error('not authenticated');
    if (!Array.isArray(opts.fontIds) || opts.fontIds.length === 0) {
      throw new Error('no fontIds provided');
    }
    const subfolder = sanitizeFs(
      opts.folderName ?? `Collected ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    );
    const targetDir = path.join(app.getPath('desktop'), 'Collected', subfolder);
    await fsp.mkdir(targetDir, { recursive: true });

    const copied: Array<{ fontId: string; path: string }> = [];
    const failed: Array<{ fontId: string; reason: string }> = [];

    for (const fontId of opts.fontIds) {
      try {
        const meta = await api!.request<{
          familyName: string;
          subfamily: string | null;
          filePath: string | null;
        }>(`/fonts/${fontId}`);
        if (!meta.filePath) {
          failed.push({ fontId, reason: 'no binary on server' });
          continue;
        }
        const res = await fetch(`${DEFAULT_SERVER_URL}/fonts/${fontId}/download`, {
          headers: { Authorization: `Bearer ${session.accessToken}` },
        });
        if (!res.ok) {
          failed.push({ fontId, reason: `HTTP ${res.status}` });
          continue;
        }
        const familyDir = path.join(targetDir, sanitizeFs(meta.familyName));
        await fsp.mkdir(familyDir, { recursive: true });
        const filename = path.basename(meta.filePath);
        const filePath = path.join(familyDir, filename);
        const buffer = Buffer.from(await res.arrayBuffer());
        await fsp.writeFile(filePath, buffer);
        copied.push({ fontId, path: filePath });
      } catch (err) {
        failed.push({ fontId, reason: err instanceof Error ? err.message : String(err) });
      }
    }

    // Write a manifest so the recipient knows what's in the folder.
    const manifest = {
      collectedAt: new Date().toISOString(),
      requested: opts.fontIds.length,
      copied: copied.length,
      failed,
      folder: targetDir,
    };
    await fsp.writeFile(
      path.join(targetDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
    );

    // Reveal the folder in Finder.
    shell.openPath(targetDir).catch(() => undefined);
    return { folder: targetDir, copied: copied.length, failed };
  });
}

function sanitizeFs(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').trim() || 'untitled';
}

app.whenReady().then(async () => {
  // Trust valid Let's Encrypt certs from our server
  app.on('certificate-error', (_event, _webContents, url, _error, _certificate, callback) => {
    if (url.startsWith('https://api.xxxspeedxxx.com')) {
      callback(true);
    } else {
      callback(false);
    }
  });

  applyDockIcon();
  api = new ApiClient({
    baseUrl: DEFAULT_SERVER_URL,
    onTokensRefreshed: (tokens) => {
      if (session) {
        session = { ...session, ...tokens };
        persistSession();
        mainWindow?.webContents.send('auth:tokens-refreshed', tokens);
      }
    },
  });
  loadSession();

  bridge = new SwiftBridge();
  bridge.on('message', (msg: BridgeMessage) => {
    if (msg.action === 'adobeScanResult' && msg.fonts) {
      void handleAdobeScanResult(msg.fonts as BridgeAdobeScanFont[]);
    } else if (msg.action === 'systemScanResult' && msg.fonts && msg.kind) {
      void handleSystemScanResult(msg.kind, msg.fonts as BridgeSystemFontEntry[]);
    } else if (msg.action === 'appChanged' && msg.bundleId) {
      const appName = msg.appName ?? msg.bundleId;
      handleAppChanged({ bundleId: msg.bundleId, appName });
      mainWindow?.webContents.send('app:frontmost', { appName, bundleId: msg.bundleId });
    }
  });
  bridge.start();

  registerIpc();
  createTray();
  await createMainWindow();

  if (session) {
    startPolling();
    maybeStartWatcher();
    triggerAdobeScan();
    triggerSystemFontScans();
  }

  autoUpdater.autoDownload = false;
  autoUpdater.on('update-available', (info) => {
    mainWindow?.webContents.send('update:available', info);
  });
  autoUpdater.on('error', (err) => {
    // eslint-disable-next-line no-console
    console.warn('[autoUpdater]', err.message);
  });
  if (!isDev) {
    autoUpdater.checkForUpdates().catch(() => undefined);
    setInterval(() => autoUpdater.checkForUpdates().catch(() => undefined), 24 * 60 * 60 * 1000);
  }
});

app.on('before-quit', () => {
  (app as unknown as { isQuitting?: boolean }).isQuitting = true;
  stopPolling();
  bridge?.stop();
});

app.on('window-all-closed', () => {
  // Keep running in tray on macOS.
});

app.on('activate', () => {
  if (!mainWindow) void createMainWindow();
  else mainWindow.show();
});
