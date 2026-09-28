// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { inpaint, type InpaintMask } from '@/edits/inpaint';

// Node has no ImageData; inpaint constructs one. A minimal stand-in is enough
// (in the worker/browser the real ImageData is used).
class FakeImageData {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data;
    this.width = width;
    this.height = height;
  }
}
(globalThis as { ImageData?: unknown }).ImageData ??= FakeImageData;

/** A solid-colour RGBA image. */
function solid(width: number, height: number, rgb: [number, number, number]): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 255;
  }
  return new ImageData(data, width, height);
}

/** A mask with a filled square hole centred in the image. */
function centreHole(width: number, height: number, size: number): InpaintMask {
  const mask = new Uint8Array(width * height);
  const x0 = Math.floor((width - size) / 2);
  const y0 = Math.floor((height - size) / 2);
  for (let y = y0; y < y0 + size; y++) {
    for (let x = x0; x < x0 + size; x++) mask[y * width + x] = 1;
  }
  return mask;
}

describe('inpaint', () => {
  it('fills a hole in a solid field with that field colour', () => {
    const w = 32;
    const h = 32;
    const img = solid(w, h, [120, 60, 200]);
    const mask = centreHole(w, h, 6);
    const out = inpaint(img, mask, { patchRadius: 3, emIterations: 3 });

    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      expect(Math.abs((out.data[i * 4] ?? 0) - 120)).toBeLessThan(6);
      expect(Math.abs((out.data[i * 4 + 1] ?? 0) - 60)).toBeLessThan(6);
      expect(Math.abs((out.data[i * 4 + 2] ?? 0) - 200)).toBeLessThan(6);
    }
  });

  it('leaves known (non-hole) pixels untouched', () => {
    const w = 24;
    const h = 24;
    const img = solid(w, h, [10, 20, 30]);
    const mask = centreHole(w, h, 4);
    const out = inpaint(img, mask, { patchRadius: 2, emIterations: 2 });
    for (let i = 0; i < w * h; i++) {
      if (mask[i]) continue;
      expect(out.data[i * 4]).toBe(10);
      expect(out.data[i * 4 + 1]).toBe(20);
      expect(out.data[i * 4 + 2]).toBe(30);
    }
  });

  it('returns an unchanged copy when the mask has no holes', () => {
    const w = 8;
    const h = 8;
    const img = solid(w, h, [200, 100, 50]);
    const out = inpaint(img, new Uint8Array(w * h), {});
    expect(Array.from(out.data)).toEqual(Array.from(img.data));
  });

  it('is deterministic for a fixed seed', () => {
    const w = 20;
    const h = 20;
    const img = solid(w, h, [70, 140, 210]);
    const mask = centreHole(w, h, 5);
    const a = inpaint(img, mask, { seed: 7 });
    const b = inpaint(img, mask, { seed: 7 });
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
  });
});
