import { describe, expect, it } from 'vitest';
import {
  DHASH_SIZE,
  dHash,
  groupDuplicates,
  hammingDistance,
  toGrayscale,
  varianceOfLaplacian,
} from '@/library/imageAnalysis';

/** Builds an RGBA buffer from a grayscale value function. */
function rgbaFrom(width: number, height: number, value: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = value(x, y);
      const i = (y * width + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  return data;
}

describe('varianceOfLaplacian', () => {
  it('is near zero for a flat image', () => {
    const w = 16;
    const h = 16;
    const gray = toGrayscale(
      rgbaFrom(w, h, () => 128),
      w,
      h,
    );
    expect(varianceOfLaplacian(gray, w, h)).toBeLessThan(1);
  });

  it('is higher for a sharp checkerboard than a smooth gradient', () => {
    const w = 32;
    const h = 32;
    const sharp = toGrayscale(
      rgbaFrom(w, h, (x, y) => ((x + y) % 2 === 0 ? 0 : 255)),
      w,
      h,
    );
    const smooth = toGrayscale(
      rgbaFrom(w, h, (x) => (x / w) * 255),
      w,
      h,
    );
    expect(varianceOfLaplacian(sharp, w, h)).toBeGreaterThan(
      varianceOfLaplacian(smooth, w, h) * 10,
    );
  });

  it('returns 0 for an image too small to have an interior', () => {
    const gray = toGrayscale(
      rgbaFrom(2, 2, () => 128),
      2,
      2,
    );
    expect(varianceOfLaplacian(gray, 2, 2)).toBe(0);
  });
});

describe('dHash', () => {
  it('produces a 16-char hex hash (64 bits)', () => {
    const w = 20;
    const h = 20;
    const gray = toGrayscale(
      rgbaFrom(w, h, (x) => (x / w) * 255),
      w,
      h,
    );
    const hash = dHash(gray, w, h);
    expect(hash).toHaveLength((DHASH_SIZE * DHASH_SIZE) / 4);
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });

  it('is identical for the same image and differs after a large change', () => {
    const w = 24;
    const h = 24;
    const gradient = toGrayscale(
      rgbaFrom(w, h, (x) => (x / w) * 255),
      w,
      h,
    );
    const inverted = toGrayscale(
      rgbaFrom(w, h, (x) => 255 - (x / w) * 255),
      w,
      h,
    );
    expect(dHash(gradient, w, h)).toBe(dHash(gradient, w, h));
    expect(hammingDistance(dHash(gradient, w, h), dHash(inverted, w, h))).toBeGreaterThan(10);
  });
});

describe('hammingDistance', () => {
  it('counts differing bits', () => {
    expect(hammingDistance('0', '1')).toBe(1); // 0000 vs 0001
    expect(hammingDistance('f', '0')).toBe(4); // 1111 vs 0000
    expect(hammingDistance('ff', 'ff')).toBe(0);
  });

  it('is infinite for mismatched lengths', () => {
    expect(hammingDistance('ff', 'f')).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('groupDuplicates', () => {
  it('groups near-identical hashes and leaves distinct ones alone', () => {
    const groups = groupDuplicates(
      [
        { id: 'a', dHash: '0000000000000000' },
        { id: 'b', dHash: '0000000000000001' }, // 1 bit from a
        { id: 'c', dHash: 'ffffffffffffffff' }, // far from both
      ],
      6,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.slice().sort()).toEqual(['a', 'b']);
  });

  it('unions transitively', () => {
    const groups = groupDuplicates(
      [
        { id: 'a', dHash: '0000000000000000' },
        { id: 'b', dHash: '0000000000000003' },
        { id: 'c', dHash: '0000000000000007' },
      ],
      2,
    );
    // a-b (2 bits) and b-c (1 bit) link; a-c is 3 bits but transitively grouped.
    expect(groups).toHaveLength(1);
    expect(groups[0]?.length).toBe(3);
  });

  it('ignores items without a hash', () => {
    expect(groupDuplicates([{ id: 'a' }, { id: 'b' }], 6)).toEqual([]);
  });
});
