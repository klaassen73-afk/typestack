import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { createCanvas, registerFont } from 'canvas';
import { redis } from '../redis/client';
import { env } from '../config/env';
import { NotFoundError } from '../lib/errors';
import type { Font } from '@shared/types';

// Track families already registered with node-canvas. registerFont is a global
// side-effect; calling it twice for the same family is harmless but wasteful.
const registered = new Set<string>();

function canvasFamilyName(font: Font): string {
  // Combine family + subfamily so two variants of the same family render
  // distinctly inside the same process.
  return font.subfamily ? `${font.familyName} ${font.subfamily}` : font.familyName;
}

async function ensureRegistered(font: Font): Promise<string> {
  const family = canvasFamilyName(font);
  if (registered.has(family)) return family;
  if (!font.filePath) throw new NotFoundError('Font binary');
  // Verify the file exists before handing it to node-canvas (registerFont
  // does NOT throw on a missing file).
  await fs.access(font.filePath);
  registerFont(font.filePath, { family });
  registered.add(family);
  return family;
}

export interface RenderPreviewOptions {
  font: Font;
  text: string;
  size: number;
  width: number;
  bgHex: string;
  fgHex: string;
}

function cacheKey(prefix: 'single' | 'waterfall', font: Font, opts: Record<string, unknown>): string {
  const h = crypto.createHash('md5').update(JSON.stringify(opts)).digest('hex');
  return `preview:${prefix}:${font.id}:${h}`;
}

async function withCache(key: string, render: () => Promise<Buffer>): Promise<Buffer> {
  const cached = await redis.getBuffer(key);
  if (cached) return cached;
  const png = await render();
  await redis.set(key, png, 'EX', env.FONT_PREVIEW_CACHE_TTL);
  return png;
}

export async function renderPreviewPng(opts: RenderPreviewOptions): Promise<Buffer> {
  const key = cacheKey('single', opts.font, {
    text: opts.text,
    size: opts.size,
    width: opts.width,
    bg: opts.bgHex,
    fg: opts.fgHex,
  });
  return withCache(key, async () => {
    const family = await ensureRegistered(opts.font);
    const padding = Math.round(opts.size * 0.25);
    const height = Math.ceil(opts.size * 1.4 + padding * 2);
    const canvas = createCanvas(opts.width, height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = `#${opts.bgHex}`;
    ctx.fillRect(0, 0, opts.width, height);
    ctx.fillStyle = `#${opts.fgHex}`;
    ctx.font = `${opts.size}px "${family}"`;
    ctx.textBaseline = 'middle';
    ctx.fillText(opts.text, padding, height / 2);
    return canvas.toBuffer('image/png');
  });
}

const WATERFALL_SIZES = [8, 10, 12, 14, 18, 24, 36, 48, 72];

export async function renderWaterfallPng(
  opts: Omit<RenderPreviewOptions, 'size'>,
): Promise<Buffer> {
  const key = cacheKey('waterfall', opts.font, {
    text: opts.text,
    width: opts.width,
    bg: opts.bgHex,
    fg: opts.fgHex,
  });
  return withCache(key, async () => {
    const family = await ensureRegistered(opts.font);
    const padding = 10;
    const lineGap = 8;
    let y = padding;
    for (const size of WATERFALL_SIZES) {
      y += Math.ceil(size * 1.3) + lineGap;
    }
    const totalHeight = y + padding;

    const canvas = createCanvas(opts.width, totalHeight);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = `#${opts.bgHex}`;
    ctx.fillRect(0, 0, opts.width, totalHeight);
    ctx.fillStyle = `#${opts.fgHex}`;

    y = padding;
    for (const size of WATERFALL_SIZES) {
      const lineHeight = Math.ceil(size * 1.3);
      ctx.font = `${size}px "${family}"`;
      ctx.textBaseline = 'top';
      ctx.fillText(opts.text, padding, y);
      y += lineHeight + lineGap;
    }

    return canvas.toBuffer('image/png');
  });
}
