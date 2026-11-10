// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { rasterizeDabs } from '@/app/removeMask';

const dab = (x: number, y: number, radius: number, erase = false) => ({ x, y, radius, erase });
const count = (mask: Uint8Array) => mask.reduce((n, v) => n + v, 0);

describe('rasterizeDabs', () => {
  it('is empty with no dabs', () => {
    expect(count(rasterizeDabs([], 20, 10))).toBe(0);
  });

  it('fills a disc whose radius is a share of the shorter side', () => {
    // 40x20 image: shorter side 20, radius 0.25 -> 5 px, centred at (20, 10).
    const mask = rasterizeDabs([dab(0.5, 0.5, 0.25)], 40, 20);
    expect(mask[10 * 40 + 20]).toBe(1);
    expect(mask[10 * 40 + 24]).toBe(1);
    expect(mask[10 * 40 + 26]).toBe(0);
    expect(mask[10 * 40 + 14]).toBe(0);
    // Roughly pi * 5^2 pixels.
    expect(count(mask)).toBeGreaterThan(70);
    expect(count(mask)).toBeLessThan(90);
  });

  it('clips a dab that hangs over the edge instead of wrapping', () => {
    const mask = rasterizeDabs([dab(0, 0, 0.3)], 20, 20);
    expect(mask[0]).toBe(1);
    expect(mask[19]).toBe(0); // far right of row 0
    expect(mask.length).toBe(400);
  });

  it('unions overlapping dabs and lets a later erase dab clear them', () => {
    const painted = rasterizeDabs([dab(0.3, 0.5, 0.15), dab(0.6, 0.5, 0.15)], 40, 20);
    const both = count(painted);
    expect(both).toBeGreaterThan(count(rasterizeDabs([dab(0.3, 0.5, 0.15)], 40, 20)));
    const erased = rasterizeDabs(
      [dab(0.3, 0.5, 0.15), dab(0.6, 0.5, 0.15), dab(0.3, 0.5, 0.15, true)],
      40,
      20,
    );
    expect(count(erased)).toBeLessThan(both);
    expect(erased[10 * 40 + 12]).toBe(0); // centre of the erased dab
    expect(erased[10 * 40 + 24]).toBe(1); // centre of the kept dab
  });

  it('still marks at least the pixel under a tiny dab', () => {
    const mask = rasterizeDabs([dab(0.5, 0.5, 0.0001)], 100, 100);
    expect(count(mask)).toBeGreaterThanOrEqual(1);
  });
});
