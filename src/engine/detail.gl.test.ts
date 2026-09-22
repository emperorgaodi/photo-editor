/**
 * Golden-pixel tests for the Detail passes (sharpening + noise reduction) in real
 * Chromium (ADR-003). Both sample their own input at pixel offsets, so each is fed
 * the target's texel size.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

const SIZE = 8;
const TEXEL = [1 / SIZE, 1 / SIZE];

function setup() {
  const context = createTestContext(SIZE, SIZE);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Builds an 8×8 grey image from a per-texel value function. */
function greyImage(value: (x: number, y: number) => number): Float32Array {
  const data = new Float32Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const v = value(x, y);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 1;
    }
  }
  return data;
}

/** Red channel at (x, y) of a flat pixel array. */
function redAt(pixels: Float32Array, x: number, y: number): number {
  return pixels[(y * SIZE + x) * 4] ?? NaN;
}

describe('sharpen pass', () => {
  test('amount 0 is identity (acceptance)', () => {
    const { gl, passes } = setup();
    const source = createTexture(gl, {
      width: SIZE,
      height: SIZE,
      format: 'rgba16f',
      data: greyImage((x) => (x < 4 ? 0.3 : 0.7)),
    });
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');
    passes.sharpen.run(source, target, { u_texel: TEXEL, u_amount: 0 });
    const pixels = readFloat(gl, target);
    expect(redAt(pixels, 2, 4)).toBeCloseTo(0.3, 3);
    expect(redAt(pixels, 6, 4)).toBeCloseTo(0.7, 3);
  });

  test('increases contrast across an edge (over/undershoot)', () => {
    const { gl, passes } = setup();
    // Vertical step: dark left (0.3), bright right (0.7), edge between x=3 and x=4.
    const source = createTexture(gl, {
      width: SIZE,
      height: SIZE,
      format: 'rgba16f',
      data: greyImage((x) => (x < 4 ? 0.3 : 0.7)),
    });
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');
    passes.sharpen.run(source, target, { u_texel: TEXEL, u_amount: 100 });
    const pixels = readFloat(gl, target);
    // Dark side of the edge undershoots below 0.3; bright side overshoots above 0.7.
    expect(redAt(pixels, 3, 4)).toBeLessThan(0.3);
    expect(redAt(pixels, 4, 4)).toBeGreaterThan(0.7);
    // Flat interior far from the edge is unchanged.
    expect(redAt(pixels, 1, 4)).toBeCloseTo(0.3, 2);
  });
});

describe('noise reduction pass', () => {
  test('amount 0 is identity (acceptance)', () => {
    const { gl, passes } = setup();
    const source = createTexture(gl, {
      width: SIZE,
      height: SIZE,
      format: 'rgba16f',
      data: greyImage((x, y) => ((x + y) % 2 === 0 ? 0.4 : 0.6)),
    });
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');
    passes.noiseReduction.run(source, target, { u_texel: TEXEL, u_amount: 0 });
    const pixels = readFloat(gl, target);
    expect(redAt(pixels, 3, 3)).toBeCloseTo(0.4, 3);
    expect(redAt(pixels, 4, 3)).toBeCloseTo(0.6, 3);
  });

  test('pulls a noisy checkerboard toward its local mean', () => {
    const { gl, passes } = setup();
    const source = createTexture(gl, {
      width: SIZE,
      height: SIZE,
      format: 'rgba16f',
      data: greyImage((x, y) => ((x + y) % 2 === 0 ? 0.4 : 0.6)),
    });
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');
    passes.noiseReduction.run(source, target, { u_texel: TEXEL, u_amount: 100 });
    const pixels = readFloat(gl, target);
    // Interior dark cell rises, interior bright cell falls: variance shrinks.
    const dark = redAt(pixels, 4, 4); // (x+y) even => 0.4 in the source
    const bright = redAt(pixels, 3, 4); // (x+y) odd => 0.6 in the source
    expect(dark).toBeGreaterThan(0.4);
    expect(bright).toBeLessThan(0.6);
    expect(bright - dark).toBeLessThan(0.2);
  });
});
