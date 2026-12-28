/**
 * Export round trip in real Chromium (ADR-003): GPU full-res readback → encode →
 * decode again, which must match the source within one 8-bit level.
 */
import { afterEach, describe, expect, test } from 'vitest';
import {
  expectBytesClose,
  onCleanup,
  releaseTestResources,
  testPattern,
} from '@/engine/glTestUtils';
import { Renderer } from '@/engine/renderer';
import { encodeImage, exportFileName, resizeImageData } from '@/io/export';

afterEach(releaseTestResources);

function createRenderer(): Renderer {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 2;
  const renderer = new Renderer(canvas);
  onCleanup(() => {
    renderer.dispose();
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  return renderer;
}

async function bitmapOf(size: number, pixels: Uint8Array): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(new ImageData(new Uint8ClampedArray(pixels), size, size));
  onCleanup(() => bitmap.close());
  return bitmap;
}

async function decodePixels(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

describe('export', () => {
  test('an unedited PNG export matches the source within ±1, upright, at full resolution', async () => {
    // Larger than the 2×2 canvas: proves the canvas size and view don't leak into exports.
    const size = 8;
    const source = testPattern(size);
    const renderer = createRenderer();
    renderer.setImage('photo', await bitmapOf(size, source));

    const blob = await encodeImage(renderer.readImage(), { format: 'png', quality: 1 });
    const decoded = await decodePixels(blob);

    expect(blob.type).toBe('image/png');
    expect([decoded.width, decoded.height]).toEqual([size, size]);
    expectBytesClose(decoded.data, source);
  });

  test('encodes JPEG with the requested type', async () => {
    const image = new ImageData(new Uint8ClampedArray(testPattern(4)), 4, 4);
    const blob = await encodeImage(image, { format: 'jpeg', quality: 0.8 });
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBeGreaterThan(0);
  });

  test('a Display P3 export looks the same as the photo, not more saturated', async () => {
    const image = new ImageData(new Uint8ClampedArray([200, 60, 60, 255]), 1, 1);
    const blob = await encodeImage(image, { format: 'png', quality: 1, colorSpace: 'display-p3' });
    expectBytesClose((await decodePixels(blob)).data, new Uint8Array([200, 60, 60, 255]));
  });

  test('readImage refuses when no photo is loaded', () => {
    expect(() => createRenderer().readImage()).toThrow(/no photo/);
  });

  test('resizeImageData caps the long edge and keeps the aspect ratio', () => {
    const image = new ImageData(new Uint8ClampedArray(8 * 4 * 4), 8, 4);
    const resized = resizeImageData(image, 4);
    expect([resized.width, resized.height]).toEqual([4, 2]);
  });

  test('resizeImageData returns the input untouched when it already fits', () => {
    const image = new ImageData(new Uint8ClampedArray(4 * 4 * 4), 4, 4);
    expect(resizeImageData(image, 8)).toBe(image);
    expect(resizeImageData(image, 0)).toBe(image);
  });

  test('exportFileName swaps or adds the extension', () => {
    expect(exportFileName('holiday.CR3', 'jpeg')).toBe('holiday.jpg');
    expect(exportFileName('scan', 'png')).toBe('scan.png');
    expect(exportFileName('.hidden', 'webp')).toBe('.hidden.webp');
    expect(exportFileName('a.b.tiff', 'webp')).toBe('a.b.webp');
  });
});
