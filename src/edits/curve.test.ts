import { describe, expect, it } from 'vitest';
import {
  CURVE_LUT_SIZE,
  IDENTITY_CURVE,
  curveToLut,
  evaluateCurve,
  type CurvePoint,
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
