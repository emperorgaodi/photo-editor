/**
 * Golden-pixel tests for the AgX look pass in real Chromium. AgX is a tone map,
 * not an identity: it outputs LINEAR values (the display encode pass follows), so
 * these assert monotonicity, roll-off of very bright input and determinism rather
 * than fixed constants.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

function setup() {
  const context = createTestContext(2, 2);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Runs AgX over a 2×2 grey fill and returns the first texel's red (linear). */
function apply(grey: number): number {
  const { gl, passes } = setup();
  const data = new Float32Array(2 * 2 * 4);
  for (let i = 0; i < 4; i++) {
    data[i * 4] = grey;
    data[i * 4 + 1] = grey;
    data[i * 4 + 2] = grey;
    data[i * 4 + 3] = 1;
  }
  const source = createTexture(gl, { width: 2, height: 2, format: 'rgba16f', data });
  const target = createRenderTarget(gl, 2, 2, 'rgba16f');
  passes.agx.run(source, target);
  return readFloat(gl, target)[0] ?? NaN;
}

describe('agx pass', () => {
  test('black maps near black', () => {
    expect(apply(0)).toBeLessThan(0.02);
  });

  test('is monotonic in input', () => {
    const dark = apply(0.05);
    const mid = apply(0.5);
    const bright = apply(2.0);
    expect(mid).toBeGreaterThan(dark);
    expect(bright).toBeGreaterThan(mid);
  });

  test('rolls very bright input off toward white, not beyond', () => {
    const out = apply(20.0);
    expect(out).toBeGreaterThan(0.9);
    expect(out).toBeLessThanOrEqual(1.01);
  });

  test('is deterministic', () => {
    expect(apply(0.4)).toBe(apply(0.4));
  });
});
