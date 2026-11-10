/**
 * Raster patches in a real browser: a cropped patch lands at its rect, a legacy
 * full-frame patch still covers the frame, and a click-fill on a large photo stores
 * a small cropped blob rather than a full-frame one.
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import { composeSource } from '@/app/patchCompositor';
import { makePatch, type RasterPatch } from '@/edits/patch';

// The PatchMatch worker is not under test here: stand in a fill that paints its mask solid red.
vi.mock('@/edits/inpaintClient', () => ({
  inpaintInWorker: async (image: ImageData, mask: Uint8Array) => {
    const out = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height);
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) out.data.set([255, 0, 0, 255], i * 4);
    }
    return out;
  },
}));
import { fillRegion } from '@/app/contentAwareFill';

const created: ImageBitmap[] = [];
afterEach(() => {
  for (const bitmap of created.splice(0)) bitmap.close();
});

/** A solid-colour canvas as PNG. */
async function png(width: number, height: number, color: string): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
}

async function baseBitmap(width: number, height: number, color: string): Promise<ImageBitmap> {
  const bitmap = await createImageBitmap(await png(width, height, color));
  created.push(bitmap);
  return bitmap;
}

/** RGBA of one pixel of a bitmap. */
function pixel(bitmap: ImageBitmap, x: number, y: number): number[] {
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0);
  return Array.from(ctx.getImageData(x, y, 1, 1).data);
}

async function compose(base: ImageBitmap, patches: RasterPatch[]): Promise<ImageBitmap> {
  const out = await composeSource(base, patches);
  created.push(out);
  return out;
}

describe('composeSource', () => {
  test('a cropped patch is drawn at its rect without scaling', async () => {
    const base = await baseBitmap(40, 30, '#0000ff');
    const patch = makePatch(await png(10, 6, '#ff0000'), { x: 5, y: 8, width: 10, height: 6 });
    const out = await compose(base, [patch]);
    expect(pixel(out, 6, 9)).toEqual([255, 0, 0, 255]); // inside the rect
    expect(pixel(out, 14, 13)).toEqual([255, 0, 0, 255]); // last pixel of the rect
    expect(pixel(out, 4, 9)).toEqual([0, 0, 255, 255]); // just left of it
    expect(pixel(out, 15, 9)).toEqual([0, 0, 255, 255]); // just right of it
    expect(pixel(out, 6, 14)).toEqual([0, 0, 255, 255]); // just below it
  });

  test('a legacy patch without a rect still covers the whole frame', async () => {
    const base = await baseBitmap(40, 30, '#0000ff');
    const out = await compose(base, [makePatch(await png(40, 30, '#00ff00'))]);
    expect(pixel(out, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(pixel(out, 39, 29)).toEqual([0, 255, 0, 255]);
  });

  test('returns the base untouched when there are no patches', async () => {
    const base = await baseBitmap(4, 4, '#0000ff');
    expect(await composeSource(base, [])).toBe(base);
  });
});

describe('fillRegion', () => {
  test('stores a window-sized blob with its position, far smaller than the frame', async () => {
    const width = 4000;
    const height = 3000;
    const source = new ImageData(width, height);
    const fill = await fillRegion(source, 2000, 1500, 40);
    expect(fill).not.toBeNull();
    const { rect } = fill!;
    // The disc plus a margin of context, nowhere near the full frame.
    expect(rect.width).toBeLessThan(400);
    expect(rect.height).toBeLessThan(400);
    expect(rect.x).toBeLessThanOrEqual(2000 - 40);
    expect(rect.x + rect.width).toBeGreaterThanOrEqual(2000 + 40);
    const bitmap = await createImageBitmap(fill!.blob);
    created.push(bitmap);
    expect([bitmap.width, bitmap.height]).toEqual([rect.width, rect.height]);
    // Opaque at the click, transparent at the window's corner.
    expect(pixel(bitmap, 2000 - rect.x, 1500 - rect.y)[3]).toBe(255);
    expect(pixel(bitmap, 0, 0)[3]).toBe(0);
  });

  test('clamps the window to the frame near an edge', async () => {
    const fill = await fillRegion(new ImageData(200, 100), 5, 5, 10);
    expect(fill!.rect.x).toBe(0);
    expect(fill!.rect.y).toBe(0);
  });
});
