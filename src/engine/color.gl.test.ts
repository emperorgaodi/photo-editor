/**
 * Golden-pixel tests for the colour-encoding passes and the linear source cache,
 * run in real headless Chromium (ADR-003). The CPU functions in `colorMath.ts`
 * are the reference the shaders must match.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { linearToSrgb, srgbToLinear } from '@/engine/colorMath';
import {
  createTestContext,
  expectBytesClose,
  maxAbsDifference,
  onCleanup,
  releaseTestResources,
  testPattern,
} from '@/engine/glTestUtils';
import { LinearSourceCache } from '@/engine/linearSource';
import { createStandardPasses, ditherAmountFor } from '@/engine/passes';
import { createRenderTarget, readFloat, readRgba8 } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

/** Half-float keeps ~10 bits of mantissa: about 0.001 absolute error near 1.0. */
const HALF_FLOAT_TOLERANCE = 1.5e-3;
/** 16 × 16 = one pixel for every possible 8-bit value. */
const ALL_BYTES_SIZE = 16;

afterEach(releaseTestResources);

function setup(width = 4, height = 4) {
  const context = createTestContext(width, height);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Every 8-bit value exactly once: R ascends, G descends, B ascends, opaque. */
function allByteValues(): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(ALL_BYTES_SIZE * ALL_BYTES_SIZE * 4);
  for (let value = 0; value < 256; value++) pixels.set([value, 255 - value, value, 255], value * 4);
  return pixels;
}

/** A float texture filled with one RGBA colour. */
function solidFloatTexture(
  gl: WebGL2RenderingContext,
  size: number,
  rgba: readonly [number, number, number, number],
): WebGLTexture {
  const data = new Float32Array(size * size * 4);
  for (let pixel = 0; pixel < size * size; pixel++) data.set(rgba, pixel * 4);
  return createTexture(gl, { width: size, height: size, format: 'rgba16f', data });
}

describe('srgbToLinear pass', () => {
  test('decodes every 8-bit value to the reference linear value', () => {
    const { gl, passes } = setup(ALL_BYTES_SIZE, ALL_BYTES_SIZE);
    const bytes = allByteValues();
    const source = createTexture(gl, {
      width: ALL_BYTES_SIZE,
      height: ALL_BYTES_SIZE,
      format: 'rgba8',
      data: bytes,
    });
    const target = createRenderTarget(gl, ALL_BYTES_SIZE, ALL_BYTES_SIZE, 'rgba16f');

    passes.srgbToLinear.run(source, target);

    const expected = Array.from(bytes, (byte, index) =>
      index % 4 === 3 ? byte / 255 : srgbToLinear(byte / 255),
    );
    expect(maxAbsDifference(readFloat(gl, target), expected)).toBeLessThanOrEqual(
      HALF_FLOAT_TOLERANCE,
    );
  });

  test('maps sRGB 0.5 to 0.214 linear, and linearToSrgb maps it back', () => {
    const { gl, passes } = setup(1, 1);
    const linear = createRenderTarget(gl, 1, 1, 'rgba16f');
    const encoded = createRenderTarget(gl, 1, 1, 'rgba16f');

    passes.srgbToLinear.run(solidFloatTexture(gl, 1, [0.5, 0.5, 0.5, 1]), linear);
    passes.linearToSrgb.run(linear.texture, encoded, { u_ditherAmount: ditherAmountFor(encoded) });

    expect(Math.abs((readFloat(gl, linear)[0] ?? 0) - 0.214041)).toBeLessThan(HALF_FLOAT_TOLERANCE);
    expect(Math.abs((readFloat(gl, encoded)[0] ?? 0) - 0.5)).toBeLessThan(HALF_FLOAT_TOLERANCE);
  });
});

describe('sRGB → linear → sRGB round trip', () => {
  function roundTrip(dither: 'for-output' | 'none'): Uint8Array {
    const { gl, passes } = setup(ALL_BYTES_SIZE, ALL_BYTES_SIZE);
    const source = createTexture(gl, {
      width: ALL_BYTES_SIZE,
      height: ALL_BYTES_SIZE,
      format: 'rgba8',
      data: allByteValues(),
    });
    const linear = createRenderTarget(gl, ALL_BYTES_SIZE, ALL_BYTES_SIZE, 'rgba16f');
    const output = createRenderTarget(gl, ALL_BYTES_SIZE, ALL_BYTES_SIZE, 'rgba8');

    passes.srgbToLinear.run(source, linear);
    passes.linearToSrgb.run(linear.texture, output, {
      u_ditherAmount: dither === 'for-output' ? ditherAmountFor(output) : 0,
    });
    return readRgba8(gl, output);
  }

  test('returns every 8-bit value within one level (acceptance criterion)', () => {
    expectBytesClose(roundTrip('none'), allByteValues());
  });

  test('stays within one level with dithering on, as when drawing to the canvas', () => {
    expectBytesClose(roundTrip('for-output'), allByteValues());
  });
});

describe('dithering', () => {
  const LEVEL = 100;
  /** Linear value whose sRGB encoding sits exactly halfway between two 8-bit levels. */
  const halfwayLinear = srgbToLinear((LEVEL + 0.5) / 255);

  function renderHalfwayGrey(ditherAmount: number): number[] {
    const { gl, passes } = setup(4, 4);
    const source = solidFloatTexture(gl, 4, [halfwayLinear, halfwayLinear, halfwayLinear, 1]);
    const output = createRenderTarget(gl, 4, 4, 'rgba8');
    passes.linearToSrgb.run(source, output, { u_ditherAmount: ditherAmount });
    return Array.from(readRgba8(gl, output)).filter((_, index) => index % 4 === 0);
  }

  test('sanity: the reference value really is halfway between levels', () => {
    expect(linearToSrgb(halfwayLinear) * 255).toBeCloseTo(LEVEL + 0.5, 6);
  });

  test('without dithering a flat in-between value collapses to a single level', () => {
    expect(new Set(renderHalfwayGrey(0)).size).toBe(1);
  });

  test('with dithering it becomes a fine mix of both neighbours averaging the true value', () => {
    const reds = renderHalfwayGrey(1 / 255);
    const mean = reds.reduce((sum, value) => sum + value, 0) / reds.length;

    expect(new Set(reds)).toEqual(new Set([LEVEL, LEVEL + 1]));
    expect(Math.abs(mean - (LEVEL + 0.5))).toBeLessThanOrEqual(0.25);
  });

  test('ditherAmountFor uses one 8-bit step for 8-bit outputs and none for float', () => {
    const { gl } = setup(1, 1);
    expect(ditherAmountFor(null)).toBe(1 / 255);
    expect(ditherAmountFor(createRenderTarget(gl, 1, 1, 'rgba8'))).toBe(1 / 255);
    expect(ditherAmountFor(createRenderTarget(gl, 1, 1, 'rgba16f'))).toBe(0);
  });
});

describe('LinearSourceCache', () => {
  async function patternBitmap(): Promise<ImageBitmap> {
    const pixels = new ImageData(new Uint8ClampedArray(testPattern(4)), 4, 4);
    const bitmap = await createImageBitmap(pixels);
    onCleanup(() => bitmap.close());
    return bitmap;
  }

  function cacheFixture() {
    const context = setup(4, 4);
    const cache = new LinearSourceCache(context, context.passes);
    onCleanup(() => cache.release());
    return { ...context, cache };
  }

  test('converts a bitmap to linear light in the working format', async () => {
    const { gl, cache } = cacheFixture();

    const target = cache.load('photo-a', await patternBitmap());

    const expected = Array.from(testPattern(4), (byte, index) =>
      index % 4 === 3 ? byte / 255 : srgbToLinear(byte / 255),
    );
    expect(target.format).toBe('rgba16f');
    expect(maxAbsDifference(readFloat(gl, target), expected)).toBeLessThanOrEqual(
      HALF_FLOAT_TOLERANCE,
    );
  });

  test('reuses the converted texture for the same key instead of converting again', async () => {
    const { cache } = cacheFixture();
    const bitmap = await patternBitmap();

    const first = cache.load('photo-a', bitmap);

    expect(cache.load('photo-a', bitmap)).toBe(first);
    expect(cache.current).toBe(first);
  });

  test('frees the previous photo when a different key is loaded', async () => {
    const { gl, cache } = cacheFixture();
    const bitmap = await patternBitmap();

    const first = cache.load('photo-a', bitmap);
    const second = cache.load('photo-b', bitmap);

    expect(second).not.toBe(first);
    expect(gl.isTexture(first.texture)).toBe(false);
    expect(cache.current).toBe(second);
  });

  test('release frees the texture so the next load converts again', async () => {
    const { gl, cache } = cacheFixture();
    const bitmap = await patternBitmap();
    const first = cache.load('photo-a', bitmap);

    cache.release();

    expect(cache.current).toBeNull();
    expect(gl.isTexture(first.texture)).toBe(false);
    expect(cache.load('photo-a', bitmap)).not.toBe(first);
  });
});
