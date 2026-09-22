import { describe, expect, it } from 'vitest';
import {
  CURVE_LUT_SIZE,
  IDENTITY_CURVE,
  IDENTITY_PARAMETRIC,
  combinedCurveLut,
  curveToLut,
  defaultChannelCurves,
  evaluateCurve,
  isIdentityChannelCurves,
  isIdentityParametric,
  parametricPoints,
  type CurvePoint,
  type ParametricCurve,
} from '@/edits/curve';

describe('evaluateCurve', () => {
  it('is the identity line for the default curve', () => {
    for (const x of [0, 0.25, 0.5, 0.75, 1]) {
      expect(evaluateCurve(IDENTITY_CURVE, x)).toBeCloseTo(x, 5);
    }
  });

  it('passes exactly through its control points', () => {
    const points: CurvePoint[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.8 },
      { x: 1, y: 1 },
    ];
    expect(evaluateCurve(points, 0)).toBeCloseTo(0, 5);
    expect(evaluateCurve(points, 0.5)).toBeCloseTo(0.8, 5);
    expect(evaluateCurve(points, 1)).toBeCloseTo(1, 5);
  });

  it('clamps inputs outside the point range to the endpoint values', () => {
    const points: CurvePoint[] = [
      { x: 0.2, y: 0.1 },
      { x: 0.8, y: 0.9 },
    ];
    expect(evaluateCurve(points, 0)).toBeCloseTo(0.1, 5);
    expect(evaluateCurve(points, 1)).toBeCloseTo(0.9, 5);
  });

  it('handles unsorted and duplicate-x points', () => {
    const points: CurvePoint[] = [
      { x: 1, y: 1 },
      { x: 0.5, y: 0.6 },
      { x: 0.5, y: 0.2 },
      { x: 0, y: 0 },
    ];
    expect(evaluateCurve(points, 0.5)).toBeCloseTo(0.6, 5); // first at x=0.5 wins
    expect(evaluateCurve(points, 1)).toBeCloseTo(1, 5);
  });
});

describe('curveToLut', () => {
  it('produces a 256-entry identity ramp for the default curve', () => {
    const lut = curveToLut(IDENTITY_CURVE);
    expect(lut).toHaveLength(CURVE_LUT_SIZE);
    expect(lut[0]).toBeCloseTo(0, 5);
    expect(lut[255]).toBeCloseTo(1, 5);
    expect(lut[128]).toBeCloseTo(128 / 255, 3);
  });

  it('never overshoots or inverts (monotone) even for a steep midtone lift', () => {
    const lut = curveToLut([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.95 },
      { x: 1, y: 1 },
    ]);
    for (let i = 0; i < lut.length; i++) {
      expect(lut[i]!).toBeGreaterThanOrEqual(0);
      expect(lut[i]!).toBeLessThanOrEqual(1);
      if (i > 0) expect(lut[i]!).toBeGreaterThanOrEqual(lut[i - 1]! - 1e-6);
    }
  });

  it('stays flat for a flat curve', () => {
    const lut = curveToLut([
      { x: 0, y: 0.5 },
      { x: 1, y: 0.5 },
    ]);
    for (const value of lut) expect(value).toBeCloseTo(0.5, 5);
  });

  it('supports a custom LUT size', () => {
    expect(curveToLut(IDENTITY_CURVE, 16)).toHaveLength(16);
  });
});

describe('channel curves', () => {
  it('defaults to all-identity and is detected as such', () => {
    const curves = defaultChannelCurves();
    expect(isIdentityChannelCurves(curves)).toBe(true);
  });

  it('is non-identity when any channel is edited', () => {
    const curves = defaultChannelCurves();
    curves.red = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.7 },
      { x: 1, y: 1 },
    ];
    expect(isIdentityChannelCurves(curves)).toBe(false);
  });
});

describe('parametric curve', () => {
  const lift: ParametricCurve = { highlights: 0, lights: 0, darks: 0, shadows: 80 };

  it('detects the identity', () => {
    expect(isIdentityParametric(IDENTITY_PARAMETRIC)).toBe(true);
    expect(isIdentityParametric(lift)).toBe(false);
  });

  it('pins the endpoints and stays monotone non-decreasing', () => {
    const points = parametricPoints({ highlights: 100, lights: -100, darks: 100, shadows: -100 });
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[points.length - 1]).toEqual({ x: 1, y: 1 });
    for (let i = 1; i < points.length; i++) {
      expect(points[i]!.y).toBeGreaterThanOrEqual(points[i - 1]!.y);
    }
  });

  it('lifts shadows above the identity but keeps the ends fixed', () => {
    const lut = combinedCurveLut(IDENTITY_CURVE, lift);
    expect(lut[0]).toBeCloseTo(0, 3);
    expect(lut[255]).toBeCloseTo(1, 3);
    // A low-shadow input is raised.
    expect(lut[51]!).toBeGreaterThan(51 / 255);
  });

  it('is exactly the master LUT when parametric is identity', () => {
    const master = curveToLut([
      { x: 0, y: 0 },
      { x: 0.5, y: 0.7 },
      { x: 1, y: 1 },
    ]);
    const combined = combinedCurveLut(
      [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.7 },
        { x: 1, y: 1 },
      ],
      IDENTITY_PARAMETRIC,
    );
    expect(Array.from(combined)).toEqual(Array.from(master));
  });

  it('composes parametric on top of the master curve, staying monotone', () => {
    const lut = combinedCurveLut(
      [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.6 },
        { x: 1, y: 1 },
      ],
      { highlights: 60, lights: 0, darks: 0, shadows: 60 },
    );
    for (let i = 1; i < lut.length; i++) {
      expect(lut[i]!).toBeGreaterThanOrEqual(lut[i - 1]! - 1e-6);
      expect(lut[i]!).toBeGreaterThanOrEqual(0);
      expect(lut[i]!).toBeLessThanOrEqual(1);
    }
  });
});
