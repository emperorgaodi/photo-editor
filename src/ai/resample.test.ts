// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { minMaxNormalize, resizePlane, rgbaToNormalizedChw } from '@/ai/resample';

describe('resizePlane', () => {
  it('keeps a flat plane flat at any size', () => {
    const out = resizePlane(new Float32Array(16).fill(0.7), 4, 4, 9, 3);
    expect(out).toHaveLength(27);
    for (const v of out) expect(v).toBeCloseTo(0.7, 6);
  });

  it('interpolates smoothly between two columns', () => {
    const out = resizePlane(new Float32Array([0, 1]), 2, 1, 4, 1);
    [0, 0.25, 0.75, 1].forEach((want, i) => expect(out[i]).toBeCloseTo(want, 5));
  });
});

describe('rgbaToNormalizedChw', () => {
  it('writes planar RGB scaled to 0..1 then (v - mean) / std', () => {
    const rgba = new Uint8ClampedArray([255, 0, 128, 255]); // one pixel
    const out = rgbaToNormalizedChw(rgba, 1, 1, 2, 2, [0.5, 0.25, 0], [0.5, 0.5, 1]);
    expect(out).toHaveLength(12);
    expect(out[0]).toBeCloseTo((1 - 0.5) / 0.5, 5); // R plane
    expect(out[4]).toBeCloseTo((0 - 0.25) / 0.5, 5); // G plane
    expect(out[8]).toBeCloseTo(128 / 255, 5); // B plane
  });
});

describe('minMaxNormalize', () => {
  it('stretches to 0..1', () => {
    const out = minMaxNormalize(new Float32Array([0.2, 0.4, 0.6]));
    expect([out[0], out[2]]).toEqual([0, 1]);
    expect(out[1]).toBeCloseTo(0.5, 5);
  });
  it('returns zeros for a flat input rather than NaN', () => {
    expect(Array.from(minMaxNormalize(new Float32Array([0.3, 0.3])))).toEqual([0, 0]);
  });
});
