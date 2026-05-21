import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { app } from 'electron';
import { EventEmitter } from 'node:events';

export interface BridgeCommand {
  action:
    | 'activate'
    | 'deactivate'
    | 'scanAdobe'
    | 'scanSystemFonts'
    | 'scanUserFonts'
    | 'watchFrontmostApp';
  fontPaths?: string[];
}

export interface BridgeSystemFontEntry {
  localPath: string;
  familyName: string;
  subfamily: string | null;
  postscriptName: string | null;
  sourceId: string;
}

export interface BridgeAdobeScanFont {
  path: string;
  family: string;
  subfamily: string | null;
  postscriptName: string | null;
  sourceId: string;
}

export interface BridgeMessage {
  success?: boolean;
  errors?: string[];
  action?: string;
  fonts?: BridgeAdobeScanFont[] | BridgeSystemFontEntry[];
  /** Set on `systemScanResult` messages: 'system' (OS-locked) or 'user-installed'. */
  kind?: 'system' | 'user-installed';
  bundleId?: string;
  appName?: string;
}

// Pure parser exposed for unit tests. Accepts the carry-over buffer from the
// previous chunk + the new chunk, returns parsed messages, the new carry-over
// buffer, and any lines that failed to JSON-parse.
export function parseChunk(
  prevBuffer: string,
  chunk: string,
): { messages: BridgeMessage[]; buffer: string; junk: string[] } {
  const combined = prevBuffer + chunk;
  const lines = combined.split('\n');
  const buffer = lines.pop() ?? '';
  const messages: BridgeMessage[] = [];
  const junk: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      messages.push(JSON.parse(trimmed) as BridgeMessage);
    } catch {
      junk.push(trimmed);
    }
  }
  return { messages, buffer, junk };
}

/**
 * Wraps the Swift CLI helper at desktop/swift-bridge/. Communicates via
 * stdin/stdout JSON (one message per line). Implemented in phase 11; phase 10
 * gracefully no-ops if the binary isn't built yet (logs a warning).
 */
export class SwiftBridge extends EventEmitter {
  private process: ChildProcess | null = null;
  private buffer = '';
  private available = false;

  start(): void {
    const binary = this.resolveBinaryPath();
    if (!fs.existsSync(binary)) {
      // eslint-disable-next-line no-console
      console.warn(`[bridge] swift-bridge binary not found at ${binary} — phase 11 builds it. CoreText calls will no-op.`);
      this.available = false;
      return;
    }
    try {
      this.process = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'] });
      this.process.stdout?.setEncoding('utf8');
      this.process.stdout?.on('data', (chunk: string) => this.handleData(chunk));
      this.process.stderr?.on('data', (chunk: Buffer) => {
        // eslint-disable-next-line no-console
        console.warn('[bridge stderr]', chunk.toString());
      });
      this.process.on('close', (code) => {
        // eslint-disable-next-line no-console
        console.log(`[bridge] exited code=${code}`);
        this.process = null;
        this.available = false;
        this.emit('exit', code);
      });
      this.available = true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[bridge] spawn failed', err);
      this.available = false;
    }
  }

  isAvailable(): boolean {
    return this.available && this.process !== null;
  }

  private resolveBinaryPath(): string {
    const isDev = !app.isPackaged;
    return isDev
      ? path.join(__dirname, '..', 'swift-bridge', '.build', 'release', 'typestack-bridge')
      : path.join(process.resourcesPath, 'typestack-bridge');
  }

  private handleData(chunk: string): void {
    const { messages, buffer, junk } = parseChunk(this.buffer, chunk);
    this.buffer = buffer;
    for (const msg of messages) this.emit('message', msg);
    for (const line of junk) {
      // eslint-disable-next-line no-console
      console.warn('[bridge] non-JSON output:', line);
    }
  }

  send(command: BridgeCommand): boolean {
    if (!this.isAvailable() || !this.process?.stdin) return false;
    this.process.stdin.write(`${JSON.stringify(command)}\n`);
    return true;
  }

  activate(fontPaths: string[]): boolean {
    if (fontPaths.length === 0) return true;
    return this.send({ action: 'activate', fontPaths });
  }

  deactivate(fontPaths: string[]): boolean {
    if (fontPaths.length === 0) return true;
    return this.send({ action: 'deactivate', fontPaths });
  }

  scanAdobe(): boolean {
    return this.send({ action: 'scanAdobe' });
  }

  scanSystemFonts(): boolean {
    return this.send({ action: 'scanSystemFonts' });
  }

  scanUserFonts(): boolean {
    return this.send({ action: 'scanUserFonts' });
  }

  watchFrontmostApp(): boolean {
    return this.send({ action: 'watchFrontmostApp' });
  }

  stop(): void {
    this.process?.kill();
    this.process = null;
    this.available = false;
  }
}
