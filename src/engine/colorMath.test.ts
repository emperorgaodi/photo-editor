// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { linearToSrgb, srgbToLinear } from '@/engine/colorMath';

describe('srgbToLinear', () => {
  test('maps mid-grey 0.5 to the reference 0.214 linear', () => {
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214041, 6);
  });

  test('keeps the end points fixed', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBeCloseTo(1, 12);
  });

  test('uses the linear segment in deep shadows', () => {
    expect(srgbToLinear(0.04)).toBeCloseTo(0.04 / 12.92, 12);
  });

  test('is continuous across the segment boundary', () => {
    expect(srgbToLinear(0.04045 + 1e-9)).toBeCloseTo(srgbToLinear(0.04045), 6);
  });

  test('clamps input outside 0..1', () => {
    expect(srgbToLinear(-0.2)).toBe(0);
    expect(srgbToLinear(1.5)).toBeCloseTo(1, 12);
  });

  test('differs materially from a 2.2 gamma approximation in the shadows', () => {
    const shadow = 10 / 255;
    expect(Math.abs(srgbToLinear(shadow) - shadow ** 2.2)).toBeGreaterThan(0.0005);
  });
});

describe('linearToSrgb', () => {
  test('maps 0.214 linear back to mid-grey', () => {
    expect(linearToSrgb(0.214041)).toBeCloseTo(0.5, 5);
  });

  test('encodes values above 1 instead of clipping them', () => {
    expect(linearToSrgb(2)).toBeGreaterThan(1);
  });

  test('clamps negative light to black', () => {
    expect(linearToSrgb(-0.1)).toBe(0);
  });

  test('round-trips every 8-bit value exactly after quantisation', () => {
    for (let byte = 0; byte <= 255; byte++) {
      expect(Math.round(linearToSrgb(srgbToLinear(byte / 255)) * 255)).toBe(byte);
    }
  });
});
