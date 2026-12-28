// @vitest-environment node
// These modules never touch the DOM, and Node's Blob/File follow the web spec
// (jsdom's Blob lacks arrayBuffer()), so Node is the closer match to a worker.
import { describe, expect, test, vi } from 'vitest';
import {
  BITMAP_OPTIONS,
  DecodeError,
  decodeImage,
  type DecodeDeps,
  type DecodeLimits,
} from '@/io/decodeImage';

const PNG_1X1 = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAMAASsJTYQAAAAASUVORK5CYII=',
  ),
  (char) => char.charCodeAt(0),
);
const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);

function fakeBitmap(width: number, height: number): ImageBitmap {
  return { width, height, close: vi.fn() } as unknown as ImageBitmap;
}

function depsReturning(bitmap: ImageBitmap) {
  return { createImageBitmap: vi.fn().mockResolvedValue(bitmap) } satisfies DecodeDeps;
}

const fileOf = (bytes: Uint8Array<ArrayBuffer>, name = 'photo') => new File([bytes], name);

describe('decodeImage', () => {
  test('decodes a PNG and reports its size and format', async () => {
    const bitmap = fakeBitmap(1, 1);

    const result = await decodeImage(fileOf(PNG_1X1), depsReturning(bitmap));

    expect(result).toEqual({ ok: true, image: { bitmap, width: 1, height: 1, format: 'png' } });
  });

  test('requests upright, unpremultiplied, sRGB-converted pixels', async () => {
    const deps = depsReturning(fakeBitmap(1, 1));

    await decodeImage(fileOf(PNG_1X1), deps);

    expect(deps.createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), BITMAP_OPTIONS);
    expect(BITMAP_OPTIONS).toMatchObject({
      imageOrientation: 'from-image',
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'default',
    });
  });

  test('trusts file bytes, not the file name', async () => {
    const result = await decodeImage(
      fileOf(JPEG_HEADER, 'misnamed.png'),
      depsReturning(fakeBitmap(6000, 4000)),
    );

    expect(result).toMatchObject({ ok: true, image: { format: 'jpeg' } });
  });

  test('rejects unsupported content without attempting to decode it', async () => {
    const deps = depsReturning(fakeBitmap(1, 1));
    const textPretendingToBeJpeg = new File(['not an image'], 'photo.jpg', { type: 'image/jpeg' });

    const result = await decodeImage(textPretendingToBeJpeg, deps);

    expect(result).toEqual({
      ok: false,
      code: 'unsupported-format',
      message:
        'Unsupported file type. Supported formats: JPEG, PNG, WebP, GIF, BMP, AVIF, CR2, CR3, RAF, RW2, ORF, TIFF, PSD, HEIC, JPEG XL.',
    });
    expect(deps.createImageBitmap).not.toHaveBeenCalled();
  });

  test('rejects an empty file as unsupported', async () => {
    const result = await decodeImage(fileOf(new Uint8Array()), depsReturning(fakeBitmap(1, 1)));
    expect(result).toMatchObject({ ok: false, code: 'unsupported-format' });
  });

  test('rejects oversized files before reading or decoding them', async () => {
    const deps = depsReturning(fakeBitmap(1, 1));
    const limits: DecodeLimits = { maxFileBytes: 4, maxPixels: Number.MAX_SAFE_INTEGER };

    const result = await decodeImage(fileOf(PNG_1X1), deps, limits);

    expect(result).toMatchObject({ ok: false, code: 'file-too-large' });
    expect(deps.createImageBitmap).not.toHaveBeenCalled();
  });

  test('rejects images over the pixel limit and releases the decoded bitmap', async () => {
    const bitmap = fakeBitmap(20_000, 20_000); // 400 MP
    const limits: DecodeLimits = { maxFileBytes: Number.MAX_SAFE_INTEGER, maxPixels: 200_000_000 };

    const result = await decodeImage(fileOf(JPEG_HEADER), depsReturning(bitmap), limits);

    expect(result).toEqual({
      ok: false,
      code: 'image-too-large',
      message: 'The image is 400 MP; the limit is 200 MP.',
    });
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  test('accepts an image exactly at the pixel limit', async () => {
    const limits: DecodeLimits = { maxFileBytes: Number.MAX_SAFE_INTEGER, maxPixels: 100 };
    const result = await decodeImage(
      fileOf(JPEG_HEADER),
      depsReturning(fakeBitmap(10, 10)),
      limits,
    );
    expect(result.ok).toBe(true);
  });

  test('reports corrupt data when the browser cannot decode it', async () => {
    const deps: DecodeDeps = {
      createImageBitmap: vi
        .fn()
        .mockRejectedValue(new Error('The source image could not be decoded.')),
    };

    const result = await decodeImage(fileOf(JPEG_HEADER), deps);

    expect(result).toMatchObject({ ok: false, code: 'decode-failed' });
  });

  test('reports an unreadable file (e.g. deleted from disk) instead of throwing', async () => {
    const unreadable = {
      size: 10,
      slice: () => ({ arrayBuffer: () => Promise.reject(new Error('NotReadableError')) }),
    } as unknown as Blob;

    const result = await decodeImage(unreadable, depsReturning(fakeBitmap(1, 1)));

    expect(result).toMatchObject({ ok: false, code: 'decode-failed' });
  });
});

describe('DecodeError', () => {
  test('carries a code and file name alongside a readable message', () => {
    const error = new DecodeError('unsupported-format', 'notes.txt', 'Unsupported file type.');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DecodeError');
    expect(error.code).toBe('unsupported-format');
    expect(error.fileName).toBe('notes.txt');
    expect(error.message).toBe('Unsupported file type.');
  });
});
