/**
 * Shared helpers for `*.gl.test.ts` files, which run in real headless Chromium
 * (Vitest `gl` project, ADR-003). Not imported by application code.
 */
import { expect } from 'vitest';
import { createGlContext, type GlContext } from '@/engine/glContext';

/** The tolerance golden-pixel tests allow: ±1/255. */
export const BYTE_TOLERANCE = 1;

const contexts: GlContext[] = [];
const cleanups: Array<() => void> = [];

/** Creates a context on a fresh canvas; released by {@link releaseTestResources}. */
export function createTestContext(width = 4, height = 4): GlContext {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = createGlContext(canvas);
  contexts.push(context);
  return context;
}

/** Registers something to free after the current test. */
export function onCleanup(cleanup: () => void): void {
  cleanups.push(cleanup);
}

/**
 * Runs registered cleanups and loses every test context. Call from `afterEach`:
 * browsers cap live WebGL contexts and silently kill the oldest.
 */
export function releaseTestResources(): void {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  contexts.splice(0).forEach(({ gl }) => gl.getExtension('WEBGL_lose_context')?.loseContext());
}

/** A size × size RGBA pattern where every pixel and channel is distinct. */
export function testPattern(size = 4): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      pixels.set([10 + x * 60, 20 + y * 60, 30 + (x + y) * 25, 255], (y * size + x) * 4);
    }
  }
  return pixels;
}

/** Reverses row order: the canvas's row 0 is its bottom, an image's row 0 is its top. */
export function flipRows(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const flipped = new Uint8Array(pixels.length);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    flipped.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), (height - 1 - y) * rowBytes);
  }
  return flipped;
}

/** Largest absolute per-element difference between two equal-length arrays. */
export function maxAbsDifference(actual: ArrayLike<number>, expected: ArrayLike<number>): number {
  expect(actual.length).toBe(expected.length);
  let worst = 0;
  for (let index = 0; index < actual.length; index++) {
    worst = Math.max(worst, Math.abs((actual[index] ?? 0) - (expected[index] ?? 0)));
  }
  return worst;
}

/** Asserts every element matches within `tolerance`. */
export function expectBytesClose(
  actual: ArrayLike<number>,
  expected: ArrayLike<number>,
  tolerance = BYTE_TOLERANCE,
): void {
  expect(maxAbsDifference(actual, expected)).toBeLessThanOrEqual(tolerance);
}
