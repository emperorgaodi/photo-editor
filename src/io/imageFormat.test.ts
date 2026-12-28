// @vitest-environment node
// These modules never touch the DOM, and Node's Blob/File follow the web spec
// (jsdom's Blob lacks arrayBuffer()), so Node is the closer match to a worker.
import { describe, expect, test } from 'vitest';
import {
  decodeStrategyFor,
  detectFormatLabel,
  detectImageFormat,
  formatLabel,
  FORMAT_SNIFF_BYTES,
  SUPPORTED_FORMAT_LABELS,
} from '@/io/imageFormat';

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

  test('recognises the M6 formats by signature', () => {
    expect(detectImageFormat(bytes(0x49, 0x49, 0x2a, 0x00))).toBe('tiff'); // little-endian
    expect(detectImageFormat(bytes(0x4d, 0x4d, 0x00, 0x2a))).toBe('tiff'); // big-endian
    expect(detectImageFormat(bytes(...ascii('8BPS')))).toBe('psd');
    // HEIC: ISO-BMFF box, "ftyp" at offset 4, "heic" brand at offset 8.
    expect(detectImageFormat(bytes(0, 0, 0, 0x18, ...ascii('ftypheic')))).toBe('heic');
    expect(detectImageFormat(bytes(0xff, 0x0a))).toBe('jxl'); // codestream
  });

  test('rejects formats that are still not supported', () => {
    // An ISO-BMFF file with a non-HEIF brand is not our HEIC.
    expect(detectImageFormat(bytes(0, 0, 0, 0x18, ...ascii('ftypmp42')))).toBeNull();
  });

  test('rejects text disguised with an image extension', () => {
    expect(detectImageFormat(bytes(...ascii('<html><body>')))).toBeNull();
  });

  test('a TIFF header is a RAW photo only when the file name says so', () => {
    const header = bytes(0x49, 0x49, 0x2a, 0x00);
    expect(detectImageFormat(header, 'DSC_1.NEF')).toBe('raw');
    expect(detectImageFormat(header, 'scan.tif')).toBe('tiff');
    expect(detectImageFormat(bytes(0xff, 0xd8, 0xff), 'renamed.dng')).toBe('jpeg');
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
    expect(SUPPORTED_FORMAT_LABELS).toEqual([
      'JPEG',
      'PNG',
      'WebP',
      'GIF',
      'BMP',
      'AVIF',
      'CR2',
      'CR3',
      'RAF',
      'RW2',
      'ORF',
      'TIFF',
      'PSD',
      'HEIC',
      'JPEG XL',
    ]);
  });
});

describe('format helpers', () => {
  test('formatLabel maps a format to its display name', () => {
    expect(formatLabel('tiff')).toBe('TIFF');
    expect(formatLabel('jxl')).toBe('JPEG XL');
  });

  test('decodeStrategyFor names the decode path', () => {
    expect(decodeStrategyFor('jpeg')).toBe('native');
    expect(decodeStrategyFor('tiff')).toBe('tiff');
    expect(decodeStrategyFor('psd')).toBe('psd');
    expect(decodeStrategyFor('heic')).toBe('native');
    expect(decodeStrategyFor('raw')).toBe('raw');
  });

  test('detectFormatLabel returns a label or null for the grid badge', () => {
    expect(detectFormatLabel(bytes(...ascii('8BPS')))).toBe('PSD');
    expect(detectFormatLabel(bytes(...ascii('nope')))).toBeNull();
    expect(detectFormatLabel(bytes(0x49, 0x49, 0x2a, 0x00), 'DSC_1.NEF')).toBe('NEF');
  });
});
