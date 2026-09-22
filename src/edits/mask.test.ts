// @vitest-environment node
/**
 * Pure mask coverage maths: linear gradients ramp 1→0 across their band, radial
 * ellipses are full inside and feather to 0 at the edge.
 */
import { describe, expect, it } from 'vitest';
import {
  defaultLinearMask,
  defaultRadialMask,
  linearCoverage,
  makeLocal,
  maskCoverage,
  radialCoverage,
  type LinearMask,
  type RadialMask,
} from '@/edits/mask';

describe('linearCoverage', () => {
  // A vertical band from y=0.4 (full) to y=0.6 (none).
  const mask: LinearMask = { kind: 'linear', p0: { x: 0.5, y: 0.4 }, p1: { x: 0.5, y: 0.6 } };

  it('is 1 before p0 and 0 after p1', () => {
    expect(linearCoverage(mask, 0.5, 0.1)).toBeCloseTo(1, 5);
    expect(linearCoverage(mask, 0.5, 0.9)).toBeCloseTo(0, 5);
  });

  it('is 0.5 at the midpoint of the band', () => {
    expect(linearCoverage(mask, 0.5, 0.5)).toBeCloseTo(0.5, 5);
  });

  it('decreases monotonically along the axis', () => {
    const a = linearCoverage(mask, 0.5, 0.45);
    const b = linearCoverage(mask, 0.5, 0.55);
    expect(a).toBeGreaterThan(b);
  });

  it('ignores the perpendicular direction', () => {
    expect(linearCoverage(mask, 0.1, 0.5)).toBeCloseTo(linearCoverage(mask, 0.9, 0.5), 5);
  });

  it('a degenerate band (p0 === p1) is fully covered', () => {
    expect(
      linearCoverage({ kind: 'linear', p0: { x: 0.5, y: 0.5 }, p1: { x: 0.5, y: 0.5 } }, 0.2, 0.2),
    ).toBe(1);
  });
});

describe('radialCoverage', () => {
  const mask: RadialMask = {
    kind: 'radial',
    center: { x: 0.5, y: 0.5 },
    radiusX: 0.25,
    radiusY: 0.25,
    rotation: 0,
    feather: 0.5,
  };

  it('is 1 at the centre and 0 well outside', () => {
    expect(radialCoverage(mask, 0.5, 0.5)).toBeCloseTo(1, 5);
    expect(radialCoverage(mask, 0.95, 0.95)).toBeCloseTo(0, 5);
  });

  it('is 0 at and beyond the ellipse edge', () => {
    expect(radialCoverage(mask, 0.75, 0.5)).toBeCloseTo(0, 5); // exactly one radius out
  });

  it('a zero-feather ellipse is a hard edge', () => {
    const hard: RadialMask = { ...mask, feather: 0 };
    expect(radialCoverage(hard, 0.6, 0.5)).toBe(1); // inside
    expect(radialCoverage(hard, 0.8, 0.5)).toBe(0); // outside
  });

  it('respects an elliptical (non-circular) radius', () => {
    const wide: RadialMask = { ...mask, radiusX: 0.4, radiusY: 0.1 };
    // A point far in x but at centre y is still inside the wide ellipse.
    expect(radialCoverage(wide, 0.75, 0.5)).toBeGreaterThan(0);
    // The same distance in y is well outside the short axis.
    expect(radialCoverage(wide, 0.5, 0.75)).toBeCloseTo(0, 5);
  });
});

describe('maskCoverage / makeLocal', () => {
  it('dispatches by mask kind', () => {
    expect(maskCoverage(defaultLinearMask(), 0.5, 0)).toBeCloseTo(1, 3);
    expect(maskCoverage(defaultRadialMask(), 0.5, 0.5)).toBeCloseTo(1, 3);
  });

  it('makes a local with a default mask, no params and unique ids', () => {
    const a = makeLocal('linear');
    const b = makeLocal('radial');
    expect(a.mask.kind).toBe('linear');
    expect(b.mask.kind).toBe('radial');
    expect(a.params).toEqual({});
    expect(a.invert).toBe(false);
    expect(a.id).not.toBe(b.id);
  });
});
