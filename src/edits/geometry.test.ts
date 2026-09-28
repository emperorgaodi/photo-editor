// @vitest-environment node
/**
 * Geometry maths: output sizing and the output→source UV remap. The geometry
 * shader must mirror sampleSourceUv exactly (guarded by a GL test).
 */
import { describe, expect, test } from 'vitest';
import {
  addRotation,
  FULL_CROP,
  IDENTITY_GEOMETRY,
  isIdentityGeometry,
  outputSize,
  sampleSourceUv,
  type Geometry,
} from '@/edits/geometry';

const source = { width: 400, height: 300 };
const geo = (partial: Partial<Geometry>): Geometry => ({ ...IDENTITY_GEOMETRY, ...partial });

describe('isIdentityGeometry', () => {
  test('true for the identity, false once anything changes', () => {
    expect(isIdentityGeometry(IDENTITY_GEOMETRY)).toBe(true);
    expect(isIdentityGeometry(geo({ rotate90: 1 }))).toBe(false);
    expect(isIdentityGeometry(geo({ flipH: true }))).toBe(false);
    expect(isIdentityGeometry(geo({ crop: { x: 0.1, y: 0, width: 0.9, height: 1 } }))).toBe(false);
  });
});

describe('outputSize', () => {
  test('is the source size at identity', () => {
    expect(outputSize(source, IDENTITY_GEOMETRY)).toEqual(source);
  });

  test('scales by the crop', () => {
    expect(outputSize(source, geo({ crop: { x: 0.25, y: 0, width: 0.5, height: 0.5 } }))).toEqual({
      width: 200,
      height: 150,
    });
  });

  test('swaps width and height for an odd rotation', () => {
    expect(outputSize(source, geo({ rotate90: 1 }))).toEqual({ width: 300, height: 400 });
    expect(outputSize(source, geo({ rotate90: 2 }))).toEqual({ width: 400, height: 300 });
  });
});

describe('sampleSourceUv', () => {
  test('is the identity map with no geometry', () => {
    expect(sampleSourceUv(IDENTITY_GEOMETRY, { x: 0.3, y: 0.7 })).toEqual({ x: 0.3, y: 0.7 });
  });

  test('remaps into the crop rectangle', () => {
    const g = geo({ crop: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 } });
    expect(sampleSourceUv(g, { x: 0, y: 0 })).toEqual({ x: 0.5, y: 0.5 });
    expect(sampleSourceUv(g, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });

  test('flips mirror the axis', () => {
    expect(sampleSourceUv(geo({ flipH: true }), { x: 0.2, y: 0.4 })).toEqual({ x: 0.8, y: 0.4 });
    expect(sampleSourceUv(geo({ flipV: true }), { x: 0.2, y: 0.4 })).toEqual({ x: 0.2, y: 0.6 });
  });

  test('a clockwise turn puts the source top-left at the output top-right', () => {
    // Output top-right (1,0) should sample the crop top-left (0,0) after one CW turn.
    const s = sampleSourceUv(geo({ rotate90: 1 }), { x: 1, y: 0 });
    expect(s.x).toBeCloseTo(0, 6);
    expect(s.y).toBeCloseTo(0, 6);
  });
});

describe('addRotation', () => {
  test('wraps clockwise turns into 0..3', () => {
    expect(addRotation(0, 1)).toBe(1);
    expect(addRotation(3, 1)).toBe(0);
    expect(addRotation(0, -1)).toBe(3);
    expect(addRotation(2, 2)).toBe(0);
  });
});

test('FULL_CROP covers the whole frame', () => {
  expect(FULL_CROP).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});
