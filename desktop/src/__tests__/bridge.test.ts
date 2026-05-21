import { describe, it, expect } from 'vitest';
import { parseChunk } from '../bridge';

describe('SwiftBridge.parseChunk', () => {
  it('parses a single complete JSON line', () => {
    const r = parseChunk('', '{"success":true,"errors":[]}\n');
    expect(r.messages).toEqual([{ success: true, errors: [] }]);
    expect(r.buffer).toBe('');
    expect(r.junk).toEqual([]);
  });

  it('handles a chunk that splits mid-message', () => {
    // First chunk is incomplete — should be carried in the buffer.
    const a = parseChunk('', '{"success":');
    expect(a.messages).toEqual([]);
    expect(a.buffer).toBe('{"success":');

    // Second chunk completes the message.
    const b = parseChunk(a.buffer, 'true,"errors":[]}\n');
    expect(b.messages).toEqual([{ success: true, errors: [] }]);
    expect(b.buffer).toBe('');
  });

  it('emits multiple messages from a single chunk', () => {
    const chunk =
      '{"success":true,"errors":[]}\n' +
      '{"action":"appChanged","bundleId":"com.adobe.InDesign","appName":"Adobe InDesign"}\n';
    const r = parseChunk('', chunk);
    expect(r.messages).toHaveLength(2);
    expect(r.messages[0]).toEqual({ success: true, errors: [] });
    expect(r.messages[1]).toMatchObject({ action: 'appChanged', bundleId: 'com.adobe.InDesign' });
  });

  it('routes non-JSON lines to the junk channel', () => {
    const chunk = 'plain stderr-style noise\n{"success":true,"errors":[]}\n';
    const r = parseChunk('', chunk);
    expect(r.messages).toEqual([{ success: true, errors: [] }]);
    expect(r.junk).toEqual(['plain stderr-style noise']);
  });

  it('skips empty lines', () => {
    const r = parseChunk('', '\n\n{"success":true,"errors":[]}\n\n');
    expect(r.messages).toEqual([{ success: true, errors: [] }]);
    expect(r.junk).toEqual([]);
  });

  it('decodes adobeScanResult payloads', () => {
    const chunk = JSON.stringify({
      action: 'adobeScanResult',
      fonts: [
        {
          path: '/Users/x/Library/Application Support/Adobe/CoreSync/plugins/livetype/.r/abc',
          family: 'Helvetica Now',
          subfamily: 'Regular',
          postscriptName: 'HelveticaNow-Regular',
          sourceId: 'adobe-deadbeef',
        },
      ],
    }) + '\n';
    const r = parseChunk('', chunk);
    expect(r.messages[0]).toMatchObject({ action: 'adobeScanResult' });
    const fonts = (r.messages[0] as { fonts: Array<{ family: string }> }).fonts;
    expect(fonts[0].family).toBe('Helvetica Now');
  });
});
