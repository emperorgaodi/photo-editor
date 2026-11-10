/**
 * removeObject in a real browser (canvas + PNG), with the two fillers stood in for:
 * the model paints solid red, PatchMatch paints solid green, so which one ran, and
 * where the result is visible, can be read straight from the patch pixels.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const fillers = vi.hoisted(() => ({
  modelFails: false,
  paint: (image: ImageData, mask: Uint8Array, rgb: number[]) => {
    const out = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
    for (let i = 0; i < mask.length; i++) if (mask[i]) out.data.set([...rgb, 255], i * 4);
    return out;
  },
}));
vi.mock('@/ai/aiInpaint', () => ({
  aiInpaint: async (image: ImageData, mask: Uint8Array) => {
    if (fillers.modelFails) throw new Error('model unavailable');
    return fillers.paint(image, mask, [255, 0, 0]);
  },
}));
vi.mock('@/edits/inpaintClient', () => ({
  inpaintInWorker: async (image: ImageData, mask: Uint8Array) =>
    fillers.paint(image, mask, [0, 255, 0]),
}));

import { RemoveAreaTooLargeError, removeObject } from '@/app/contentAwareFill';

const bitmaps: ImageBitmap[] = [];
beforeEach(() => {
  fillers.modelFails = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  for (const b of bitmaps.splice(0)) b.close();
  vi.restoreAllMocks();
});

/** A source-size mask with a filled rectangle. */
function rectMask(width: number, height: number, x0: number, y0: number, w: number, h: number) {
  const mask = new Uint8Array(width * height);
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) mask[y * width + x] = 1;
  return mask;
}

async function pixelOf(blob: Blob, x: number, y: number): Promise<number[]> {
  const bitmap = await createImageBitmap(blob);
  bitmaps.push(bitmap);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  return Array.from(ctx.getImageData(x, y, 1, 1).data);
}

describe('removeObject', () => {
  test('returns null for an empty mask', async () => {
    expect(await removeObject(new ImageData(100, 100), new Uint8Array(100 * 100))).toBeNull();
  });

  test('crops a window around the mask with context, small for a big photo', async () => {
    const source = new ImageData(3000, 2000);
    const result = await removeObject(source, rectMask(3000, 2000, 1000, 800, 100, 60));
    const { rect } = result!;
    // Mask box 100x60 -> margin max(64, 50) = 64 on every side.
    expect(rect).toEqual({ x: 936, y: 736, width: 228, height: 188 });
    expect(rect.width * rect.height).toBeLessThan(0.01 * 3000 * 2000);
  });

  test('clamps the window to the photo when the mask is near an edge', async () => {
    const result = await removeObject(new ImageData(300, 200), rectMask(300, 200, 0, 0, 20, 20));
    expect(result!.rect).toEqual({ x: 0, y: 0, width: 84, height: 84 });
  });

  test('is visible only inside the mask: opaque in the middle, transparent away from it', async () => {
    const result = await removeObject(new ImageData(300, 200), rectMask(300, 200, 100, 80, 40, 30));
    const { rect, blob } = result!;
    expect(await pixelOf(blob, 120 - rect.x, 95 - rect.y)).toEqual([255, 0, 0, 255]);
    expect((await pixelOf(blob, 0, 0))[3]).toBe(0); // window corner, far from the mask
    expect((await pixelOf(blob, 100 - rect.x - 8, 95 - rect.y))[3]).toBe(0); // left of the mask
  });

  test('uses the model when it works', async () => {
    const result = await removeObject(new ImageData(300, 200), rectMask(300, 200, 100, 80, 40, 30));
    expect(result!.engine).toBe('migan');
  });

  test('falls back to PatchMatch, and says so, when the model fails', async () => {
    fillers.modelFails = true;
    const result = await removeObject(new ImageData(300, 200), rectMask(300, 200, 100, 80, 40, 30));
    expect(result!.engine).toBe('patchmatch');
    const { rect, blob } = result!;
    expect(await pixelOf(blob, 120 - rect.x, 95 - rect.y)).toEqual([0, 255, 0, 255]);
  });

  test('rejects a mask covering most of the photo', async () => {
    await expect(
      removeObject(new ImageData(100, 100), rectMask(100, 100, 5, 5, 90, 90)),
    ).rejects.toBeInstanceOf(RemoveAreaTooLargeError);
  });

  test('rejects a mask of the wrong size', async () => {
    await expect(removeObject(new ImageData(10, 10), new Uint8Array(5))).rejects.toThrow(/size/);
  });
});
