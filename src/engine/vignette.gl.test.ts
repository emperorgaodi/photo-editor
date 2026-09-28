/**
 * Golden-pixel tests for the vignette pass in real Chromium (ADR-003). Spatial,
 * so it runs on an N×N target and compares a corner against the centre.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import type { Uniforms } from '@/engine/pass';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const SIZE = 16;

afterEach(releaseTestResources);

/** Runs the vignette on a solid grey field and returns the float pixels. */
function run(grey: number, uniforms: Uniforms): Float32Array {
  const { gl } = createTestContext(SIZE, SIZE);
  const passes = createStandardPasses(gl);
  onCleanup(() => passes.dispose());
  const data = new Float32Array(SIZE * SIZE * 4);
  for (let i = 0; i < data.length; i += 4) data.set([grey, grey, grey, 1], i);
  const source = createTexture(gl, { width: SIZE, height: SIZE, format: 'rgba16f', data });
  const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');
  passes.vignette.run(source, target, uniforms);
  return readFloat(gl, target);
}

/** Red channel at pixel (x, y). */
function at(pixels: Float32Array, x: number, y: number): number {
  return pixels[(y * SIZE + x) * 4] ?? NaN;
}

const NEUTRAL = { u_midpoint: 50, u_feather: 50, u_roundness: 0 };

describe('vignette pass', () => {
  test('amount 0 is identity everywhere', () => {
    const out = run(0.5, { u_amount: 0, ...NEUTRAL });
    expect(at(out, SIZE / 2, SIZE / 2)).toBeCloseTo(0.5, 3);
    expect(at(out, 0, 0)).toBeCloseTo(0.5, 3);
  });

  test('negative amount darkens the corners but not the centre', () => {
    const out = run(0.5, { u_amount: -100, ...NEUTRAL });
    const corner = at(out, 0, 0);
    const centre = at(out, SIZE / 2, SIZE / 2);
    expect(corner).toBeLessThan(centre);
    expect(centre).toBeCloseTo(0.5, 2);
  });

  test('positive amount lightens the corners', () => {
    const out = run(0.4, { u_amount: 100, ...NEUTRAL });
    expect(at(out, 0, 0)).toBeGreaterThan(0.4);
  });
});
