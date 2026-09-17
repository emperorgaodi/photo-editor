/**
 * Golden-pixel tests for the exposure/contrast pass in real Chromium (ADR-003).
 * Both operate in linear light on a float working texture.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const TOLERANCE = 1.5e-3; // half-float precision near these magnitudes
const CONTRAST_PIVOT = 0.18;

afterEach(releaseTestResources);

function setup() {
  const context = createTestContext(1, 1);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Runs the pass on a solid grey and returns the resulting red channel. */
function apply(grey: number, uniforms: { u_exposure: number; u_contrast: number }): number {
  const { gl, passes } = setup();
  const source = createTexture(gl, {
    width: 1,
    height: 1,
    format: 'rgba16f',
    data: new Float32Array([grey, grey, grey, 1]),
  });
  const target = createRenderTarget(gl, 1, 1, 'rgba16f');
  passes.exposureContrast.run(source, target, uniforms);
  return readFloat(gl, target)[0] ?? NaN;
}

describe('exposure/contrast pass', () => {
  test('exposure +1 doubles 0.25 to 0.5 (acceptance)', () => {
    expect(apply(0.25, { u_exposure: 1, u_contrast: 0 })).toBeCloseTo(0.5, 3);
  });

  test('exposure -1 halves a value', () => {
    expect(apply(0.5, { u_exposure: -1, u_contrast: 0 })).toBeCloseTo(0.25, 3);
  });

  test('contrast 0 is identity (acceptance)', () => {
    for (const grey of [0.05, 0.18, 0.5, 0.9]) {
      expect(apply(grey, { u_exposure: 0, u_contrast: 0 })).toBeCloseTo(grey, 3);
    }
  });

  test('the pivot is a fixed point of contrast', () => {
    expect(apply(CONTRAST_PIVOT, { u_exposure: 0, u_contrast: 60 })).toBeCloseTo(CONTRAST_PIVOT, 3);
    expect(apply(CONTRAST_PIVOT, { u_exposure: 0, u_contrast: -60 })).toBeCloseTo(
      CONTRAST_PIVOT,
      3,
    );
  });

  test('positive contrast pushes tones away from the pivot, negative pulls them in', () => {
    const bright = 0.5; // above the pivot
    const dark = 0.05; // below the pivot
    expect(apply(bright, { u_exposure: 0, u_contrast: 50 })).toBeGreaterThan(bright + TOLERANCE);
    expect(apply(dark, { u_exposure: 0, u_contrast: 50 })).toBeLessThan(dark - TOLERANCE);
    expect(apply(bright, { u_exposure: 0, u_contrast: -50 })).toBeLessThan(bright - TOLERANCE);
  });
});
