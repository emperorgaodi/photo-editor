/**
 * Golden-pixel tests for the tone-curve pass in real Chromium (ADR-003). The
 * pass samples a 256-entry LUT (built by `CurveLut` from control points) and
 * remaps each channel in linear light.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { defaultChannelCurves, defaultCurve, type CurvePoint } from '@/edits/curve';
import { CurveLut } from '@/engine/curveLut';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

function setup() {
  const context = createTestContext(1, 1);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  const lut = new CurveLut(context.gl);
  onCleanup(() => {
    passes.dispose();
    lut.dispose();
  });
  return { ...context, passes, lut };
}

/** Runs the curve pass on a solid grey with `points` as the master curve; returns red. */
function apply(grey: number, points: CurvePoint[]): number {
  return applyChannels(grey, { ...defaultChannelCurves(), master: points })[0];
}

/** Runs the curve pass on a solid grey with full per-channel curves; returns [r,g,b]. */
function applyChannels(
  grey: number,
  curves: Parameters<CurveLut['ensure']>[0],
): [number, number, number] {
  const { gl, passes, lut } = setup();
  const source = createTexture(gl, {
    width: 1,
    height: 1,
    format: 'rgba16f',
    data: new Float32Array([grey, grey, grey, 1]),
  });
  const target = createRenderTarget(gl, 1, 1, 'rgba16f');
  passes.curve.run(source, target, {}, [
    { name: 'u_curveLut', texture: lut.ensure(curves), unit: 1 },
  ]);
  const out = readFloat(gl, target);
  return [out[0] ?? NaN, out[1] ?? NaN, out[2] ?? NaN];
}

describe('tone-curve pass', () => {
  test('the identity curve is a passthrough (acceptance)', () => {
    for (const grey of [0, 0.25, 0.5, 0.75, 1]) {
      expect(apply(grey, defaultCurve())).toBeCloseTo(grey, 2);
    }
  });

  test('a midtone lift raises the middle and holds the endpoints', () => {
    const lift: CurvePoint[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.8 },
      { x: 1, y: 1 },
    ];
    expect(apply(0.0, lift)).toBeCloseTo(0, 2);
    expect(apply(0.5, lift)).toBeCloseTo(0.8, 2);
    expect(apply(1.0, lift)).toBeCloseTo(1, 2);
    // Above the input, and monotonically increasing across the range.
    expect(apply(0.5, lift)).toBeGreaterThan(0.5);
    expect(apply(0.25, lift)).toBeLessThan(apply(0.5, lift));
    expect(apply(0.5, lift)).toBeLessThan(apply(0.75, lift));
  });

  test('a per-channel red curve lifts only the red channel', () => {
    const lift: CurvePoint[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.8 },
      { x: 1, y: 1 },
    ];
    const [r, g, b] = applyChannels(0.5, { ...defaultChannelCurves(), red: lift });
    expect(r).toBeCloseTo(0.8, 2); // red curve applied
    expect(g).toBeCloseTo(0.5, 2); // green untouched
    expect(b).toBeCloseTo(0.5, 2); // blue untouched
  });

  test('the master curve composes under a per-channel curve', () => {
    const master: CurvePoint[] = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.6 },
      { x: 1, y: 1 },
    ];
    const green: CurvePoint[] = [
      { x: 0, y: 0 },
      { x: 0.6, y: 0.9 },
      { x: 1, y: 1 },
    ];
    // master(0.5)=0.6, then green(0.6)=0.9 for the green channel.
    const [, g] = applyChannels(0.5, { ...defaultChannelCurves(), master, green });
    expect(g).toBeCloseTo(0.9, 2);
  });
});
