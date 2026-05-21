import path from 'node:path';
import fsp from 'node:fs/promises';
import { redis } from '../redis/client';
import { env } from '../config/env';
import { query } from '../db/pool';
import { countFontsBySource, upsertFontBySource } from '../models/font';
import type { Font, IntegrationStatus } from '@shared/types';
import type { AdobeScanBody } from '../validators/integrations';

// Adobe Fonts is preview/browse-only per project decision
// [[project-typestack-decisions]] #1 — entries here are stored as source='adobe'
// with a server-side file_path (populated by a follow-up /upload call).
// The Swift bridge / Electron must NOT pass these paths to CoreText.

const LAST_SCAN_KEY = 'integrations:adobe:last-scan';
const STORAGE_DIR = path.join(env.STORAGE_PATH, 'adobe');

function adobeFilePath(machineId: string, sourceId: string, ext: string): string {
  const safeMachine = machineId.replace(/[\\/:*?"<>|]/g, '_');
  const safeSource = sourceId.replace(/[\\/:*?"<>|]/g, '_');
  return path.join(STORAGE_DIR, safeMachine, `${safeSource}${ext}`);
}

/**
 * Detect font binary format by magic bytes. Adobe Fonts files in
 * `~/Library/.../livetype/.r/` have no extension, so we sniff the header.
 */
export function detectFontExt(buffer: Buffer): string {
  if (buffer.length < 4) return '.bin';
  const head = buffer.subarray(0, 4);
  // TrueType: 0x00010000
  if (head[0] === 0x00 && head[1] === 0x01 && head[2] === 0x00 && head[3] === 0x00) return '.ttf';
  // PostScript-flavored OpenType: "OTTO"
  if (head[0] === 0x4f && head[1] === 0x54 && head[2] === 0x54 && head[3] === 0x4f) return '.otf';
  // TrueType collection: "ttcf"
  if (head[0] === 0x74 && head[1] === 0x74 && head[2] === 0x63 && head[3] === 0x66) return '.ttc';
  // WOFF: "wOFF"
  if (head[0] === 0x77 && head[1] === 0x4f && head[2] === 0x46 && head[3] === 0x46) return '.woff';
  // WOFF2: "wOF2"
  if (head[0] === 0x77 && head[1] === 0x4f && head[2] === 0x46 && head[3] === 0x32) return '.woff2';
  // Older TrueType: "true"
  if (head[0] === 0x74 && head[1] === 0x72 && head[2] === 0x75 && head[3] === 0x65) return '.ttf';
  return '.bin';
}

export interface AdobeScanResult {
  scanned: number;
  registered: Font[];
  missingBinaries: string[];
}

/**
 * Stage 1 of Adobe sync: receive metadata for everything the desktop scanned.
 * Upsert rows (source='adobe', file_path preserved if it already exists on the
 * server) and return the list of sourceIds we still need binaries for.
 */
export async function processAdobeScan(payload: AdobeScanBody): Promise<AdobeScanResult> {
  const registered: Font[] = [];
  const missingBinaries: string[] = [];
  const scannedAt = payload.scannedAt ?? new Date().toISOString();

  for (const entry of payload.fonts) {
    // Look up existing row to preserve any prior server-side file_path.
    const { rows } = await query<{ file_path: string | null }>(
      "SELECT file_path FROM fonts WHERE source = 'adobe' AND source_id = $1",
      [entry.sourceId],
    );
    const existingPath = rows[0]?.file_path ?? null;
    const serverSidePathExists = existingPath
      ? await fsp.access(existingPath).then(() => true).catch(() => false)
      : false;

    const font = await upsertFontBySource({
      source: 'adobe',
      sourceId: entry.sourceId,
      familyName: entry.familyName,
      subfamily: entry.subfamily ?? null,
      postscriptName: entry.postscriptName ?? null,
      filePath: serverSidePathExists ? existingPath : null,
      metadata: {
        adobeLocalPath: entry.localPath,
        adobeMachineId: payload.machineId,
        adobeScannedAt: scannedAt,
      },
    });
    registered.push(font);

    if (!serverSidePathExists) {
      missingBinaries.push(entry.sourceId);
    }
  }

  await redis.set(LAST_SCAN_KEY, scannedAt);
  await redis.set(`integrations:adobe:last-scan-machine:${payload.machineId}`, scannedAt);

  return {
    scanned: payload.fonts.length,
    registered,
    missingBinaries,
  };
}

export interface AdobeUploadResult {
  uploaded: Array<{ sourceId: string; filePath: string; format: string }>;
  failed: Array<{ sourceId: string; error: string }>;
}

/**
 * Stage 2 of Adobe sync: receive the actual font binaries for the sourceIds the
 * scan flagged as missing. Detect format from magic bytes, write to storage,
 * update the row's file_path.
 */
export async function processAdobeUpload(
  machineId: string,
  files: Array<{ fieldname: string; buffer: Buffer; size: number }>,
): Promise<AdobeUploadResult> {
  const uploaded: AdobeUploadResult['uploaded'] = [];
  const failed: AdobeUploadResult['failed'] = [];

  for (const file of files) {
    const sourceId = file.fieldname;
    try {
      const { rows } = await query<{ id: string }>(
        "SELECT id FROM fonts WHERE source = 'adobe' AND source_id = $1",
        [sourceId],
      );
      if (rows.length === 0) {
        throw new Error(`unknown sourceId — POST /scan with this sourceId first`);
      }
      const ext = detectFontExt(file.buffer);
      if (ext === '.bin') {
        throw new Error(`unrecognized font format`);
      }
      const targetPath = adobeFilePath(machineId, sourceId, ext);
      await fsp.mkdir(path.dirname(targetPath), { recursive: true });
      await fsp.writeFile(targetPath, file.buffer);

      await query(
        `UPDATE fonts
           SET file_path = $1,
               metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb
         WHERE source = 'adobe' AND source_id = $3`,
        [
          targetPath,
          JSON.stringify({ adobeBinaryUploadedAt: new Date().toISOString(), size: file.size }),
          sourceId,
        ],
      );

      uploaded.push({ sourceId, filePath: targetPath, format: ext });
    } catch (err) {
      failed.push({
        sourceId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { uploaded, failed };
}

/**
 * Sibling of processAdobeScan but for the macOS system/user font surfaces.
 * Metadata-only — TypeStack never stores binaries for these. Server keeps the
 * desktop-reported local path so the desktop client can still resolve the
 * file if it needs to read it later (e.g., to upload on demand for a preview).
 */
export async function processSystemScan(payload: {
  machineId: string;
  kind: 'system' | 'user-installed';
  scannedAt?: string;
  fonts: Array<{
    localPath: string;
    familyName: string;
    subfamily?: string | null;
    postscriptName?: string | null;
    sourceId: string;
  }>;
}): Promise<{ scanned: number; registered: Font[] }> {
  const scannedAt = payload.scannedAt ?? new Date().toISOString();
  const registered: Font[] = [];
  for (const entry of payload.fonts) {
    const font = await upsertFontBySource({
      source: payload.kind,
      sourceId: entry.sourceId,
      familyName: entry.familyName,
      subfamily: entry.subfamily ?? null,
      postscriptName: entry.postscriptName ?? null,
      // Path on the desktop user's machine — informational only, server never
      // reads it. For 'system' fonts it's identical across Macs; for
      // 'user-installed' it varies. Last-write-wins via upsertFontBySource.
      filePath: entry.localPath,
      metadata: {
        machineId: payload.machineId,
        scannedAt,
      },
    });
    registered.push(font);
  }
  const lastKey = `integrations:${payload.kind}:last-scan`;
  await redis.set(lastKey, scannedAt);
  await redis.set(`${lastKey}-machine:${payload.machineId}`, scannedAt);
  return { scanned: payload.fonts.length, registered };
}

export async function getAdobeStatus(): Promise<IntegrationStatus> {
  const [bySource, lastScanAt, withBinaries] = await Promise.all([
    countFontsBySource(),
    redis.get(LAST_SCAN_KEY),
    query<{ count: number }>(
      "SELECT count(*)::int AS count FROM fonts WHERE source = 'adobe' AND file_path IS NOT NULL",
    ).then((r) => r.rows[0]?.count ?? 0),
  ]);
  return {
    source: 'adobe',
    count: bySource.adobe,
    lastSyncedAt: lastScanAt ?? null,
    inProgress: false,
    // Stash the with-binaries count in metadata-style — kept compatible with
    // the IntegrationStatus shape by including via JSON.stringify on the client.
    ...({ withBinaries } as object),
  };
}
