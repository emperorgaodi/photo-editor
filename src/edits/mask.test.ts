// @vitest-environment node
/**
 * Pure mask coverage maths: linear gradients ramp 1→0 across their band, radial
 * ellipses are full inside and feather to 0 at the edge.
 */
import { describe, expect, it } from 'vitest';
import {
  defaultDepthMask,
  defaultLinearMask,
  defaultRadialMask,
  brushCoverage,
  brushDabTexels,
  colorRangeCoverage,
  linearCoverage,
  luminanceCoverage,
  makeLocal,
  maskCoverage,
  radialCoverage,
  MAX_BRUSH_DABS,
  type BrushMask,
  type ColorRangeMask,
  type LinearMask,
  type LuminanceMask,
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

describe('luminanceCoverage', () => {
  const mask: LuminanceMask = { kind: 'luminance', range: [0.3, 0.7], feather: 0.1 };

  it('is 1 inside the band and 0 well outside', () => {
    expect(luminanceCoverage(mask, 0.5)).toBeCloseTo(1, 5);
    expect(luminanceCoverage(mask, 0.05)).toBeCloseTo(0, 5);
    expect(luminanceCoverage(mask, 0.95)).toBeCloseTo(0, 5);
  });

  it('feathers to 0.5 at the middle of each ramp', () => {
    expect(luminanceCoverage(mask, 0.25)).toBeCloseTo(0.5, 5); // below lo
    expect(luminanceCoverage(mask, 0.75)).toBeCloseTo(0.5, 5); // above hi
  });

  it('makeLocal("luminance") defaults to a midtone band', () => {
    const local = makeLocal('luminance');
    expect(local.mask.kind).toBe('luminance');
  });
});

describe('colorRangeCoverage', () => {
  const mask: ColorRangeMask = {
    kind: 'colorRange',
    color: [0.5, 0.2, 0.2],
    tolerance: 0.1,
    feather: 0.1,
  };

  it('is 1 at the target colour and 0 for a distant colour', () => {
    expect(colorRangeCoverage(mask, 0.5, 0.2, 0.2)).toBeCloseTo(1, 5);
    expect(colorRangeCoverage(mask, 0.0, 0.9, 0.9)).toBeCloseTo(0, 5);
  });

  it('feathers to 0.5 at tolerance + half-feather distance', () => {
    // Distance exactly tolerance + feather/2 along one channel.
    const d = mask.tolerance + mask.feather / 2;
    expect(colorRangeCoverage(mask, 0.5 + d, 0.2, 0.2)).toBeCloseTo(0.5, 5);
  });

  it('makeLocal("colorRange") starts at a neutral target', () => {
    expect(makeLocal('colorRange').mask.kind).toBe('colorRange');
  });
});

describe('brushCoverage', () => {
  const mask: BrushMask = {
    kind: 'brush',
    dabs: [{ x: 0.5, y: 0.5, radius: 0.2, erase: false }],
    feather: 0.5,
  };

  it('is 1 at a paint dab centre and 0 well outside every dab', () => {
    expect(brushCoverage(mask, 0.5, 0.5)).toBeCloseTo(1, 5);
    expect(brushCoverage(mask, 0.95, 0.95)).toBeCloseTo(0, 5);
  });

  it('erase dabs subtract coverage', () => {
    const erased: BrushMask = {
      kind: 'brush',
      dabs: [
        { x: 0.5, y: 0.5, radius: 0.2, erase: false },
        { x: 0.5, y: 0.5, radius: 0.2, erase: true },
      ],
      feather: 0.5,
    };
    expect(brushCoverage(erased, 0.5, 0.5)).toBeCloseTo(0, 5);
  });

  it('an empty mask covers nothing', () => {
    expect(brushCoverage({ kind: 'brush', dabs: [], feather: 0.5 }, 0.5, 0.5)).toBe(0);
    expect(maskCoverage({ kind: 'brush', dabs: [], feather: 0.5 }, 0.5, 0.5)).toBe(0);
  });
});

describe('brushDabTexels', () => {
  it('packs each dab as xy/radius/sign', () => {
    const { data, count } = brushDabTexels({
      kind: 'brush',
      dabs: [{ x: 0.25, y: 0.75, radius: 0.1, erase: true }],
      feather: 0.5,
    });
    expect(count).toBe(1);
    expect(data[0]).toBeCloseTo(0.25, 5);
    expect(data[1]).toBeCloseTo(0.75, 5);
    expect(data[2]).toBeCloseTo(0.1, 5);
    expect(data[3]).toBe(-1);
  });

  it('caps the packed dab count at MAX_BRUSH_DABS', () => {
    const dabs = Array.from({ length: MAX_BRUSH_DABS + 500 }, () => ({
      x: 0.5,
      y: 0.5,
      radius: 0.05,
      erase: false,
    }));
    const { count } = brushDabTexels({ kind: 'brush', dabs, feather: 0.5 });
    expect(count).toBe(MAX_BRUSH_DABS);
  });
});

describe('maskCoverage / makeLocal', () => {
  it('dispatches by mask kind', () => {
    expect(maskCoverage(defaultLinearMask(), 0.5, 0)).toBeCloseTo(1, 3);
    expect(maskCoverage(defaultRadialMask(), 0.5, 0.5)).toBeCloseTo(1, 3);
  });

  it('makeLocal("brush") starts empty', () => {
    const local = makeLocal('brush');
    expect(local.mask.kind).toBe('brush');
    if (local.mask.kind === 'brush') expect(local.mask.dabs).toEqual([]);
  });

  it('subject and sky masks are reference-only and survive a JSON round trip', () => {
    for (const kind of ['subject', 'sky'] as const) {
      const local = makeLocal(kind);
      expect(local.mask).toEqual({ kind });
      expect(JSON.parse(JSON.stringify(local.mask))).toEqual({ kind });
    }
  });

  it('a default depth mask selects the nearer half and is plain JSON', () => {
    const mask = defaultDepthMask();
    expect(mask).toEqual({ kind: 'depth', range: [0, 0.5], feather: 0.15 });
    expect(makeLocal('depth').mask).toEqual(mask);
    expect(JSON.parse(JSON.stringify(mask))).toEqual(mask);
  });

  it('image-driven masks have no positional coverage (they are evaluated per pixel)', () => {
    expect(maskCoverage(makeLocal('subject').mask, 0.2, 0.2)).toBe(1);
    expect(maskCoverage(defaultDepthMask(), 0.2, 0.2)).toBe(1);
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
