// @vitest-environment node
// These modules never touch the DOM, and Node's Blob/File follow the web spec
// (jsdom's Blob lacks arrayBuffer()), so Node is the closer match to a worker.
import { describe, expect, test } from 'vitest';
import { detectImageFormat, FORMAT_SNIFF_BYTES, SUPPORTED_FORMAT_LABELS } from '@/io/imageFormat';

/** A complete, valid 1×1 PNG — proves detection matches real file bytes. */
const PNG_1X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAMAASsJTYQAAAAASUVORK5CYII=',
  ),
  (char) => char.charCodeAt(0),
);

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

describe('detectImageFormat', () => {
  test('recognises a real PNG file', () => {
    expect(detectImageFormat(PNG_1X1)).toBe('png');
  });

  test('recognises JPEG regardless of the APPn marker that follows', () => {
    expect(detectImageFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg'); // JFIF
    expect(detectImageFormat(bytes(0xff, 0xd8, 0xff, 0xe1))).toBe('jpeg'); // EXIF
  });

  test('recognises WebP inside its RIFF container', () => {
    const header = bytes(...ascii('RIFF'), 0x24, 0x00, 0x00, 0x00, ...ascii('WEBP'));
    expect(detectImageFormat(header)).toBe('webp');
  });

  test('rejects other RIFF containers such as WAV audio', () => {
    const header = bytes(...ascii('RIFF'), 0x24, 0x00, 0x00, 0x00, ...ascii('WAVE'));
    expect(detectImageFormat(header)).toBeNull();
  });

  test('rejects formats that are not supported yet', () => {
    expect(detectImageFormat(bytes(...ascii('GIF89a')))).toBeNull();
    expect(detectImageFormat(bytes(0x49, 0x49, 0x2a, 0x00))).toBeNull(); // TIFF, arrives in M6
  });

  test('rejects text disguised with an image extension', () => {
    expect(detectImageFormat(bytes(...ascii('<html><body>')))).toBeNull();
  });

  test('returns null for truncated or empty input instead of reading past the end', () => {
    expect(detectImageFormat(bytes())).toBeNull();
    expect(detectImageFormat(bytes(0xff, 0xd8))).toBeNull();
    expect(detectImageFormat(bytes(...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WE')))).toBeNull();
  });
});

describe('format constants', () => {
  test('the sniff length is enough for the longest signature (WebP needs 12 bytes)', () => {
    expect(FORMAT_SNIFF_BYTES).toBeGreaterThanOrEqual(12);
  });

  test('lists every supported format for error messages', () => {
    expect(SUPPORTED_FORMAT_LABELS).toEqual(['JPEG', 'PNG', 'WebP']);
  });
});
