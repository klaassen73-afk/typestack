import { describe, it, expect } from 'vitest';
import { detectFontExt } from './adobeFonts';

describe('adobeFonts.detectFontExt', () => {
  it('detects TrueType (0x00010000) → .ttf', () => {
    expect(detectFontExt(Buffer.from([0x00, 0x01, 0x00, 0x00]))).toBe('.ttf');
  });

  it('detects OpenType-CFF ("OTTO") → .otf', () => {
    expect(detectFontExt(Buffer.from('OTTO', 'ascii'))).toBe('.otf');
  });

  it('detects TrueType Collection ("ttcf") → .ttc', () => {
    expect(detectFontExt(Buffer.from('ttcf', 'ascii'))).toBe('.ttc');
  });

  it('detects WOFF and WOFF2', () => {
    expect(detectFontExt(Buffer.from('wOFF', 'ascii'))).toBe('.woff');
    expect(detectFontExt(Buffer.from('wOF2', 'ascii'))).toBe('.woff2');
  });

  it('returns .bin for unknown magic', () => {
    expect(detectFontExt(Buffer.from([0xde, 0xad, 0xbe, 0xef]))).toBe('.bin');
  });

  it('returns .bin for short buffers', () => {
    expect(detectFontExt(Buffer.from([0x00]))).toBe('.bin');
  });
});
