/**
 * Golden-pixel test for the white-balance pass in real Chromium. Guards against
 * the shader drifting from whiteBalanceMultipliers() in edits/whiteBalance.ts.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { whiteBalanceMultipliers } from '@/edits/whiteBalance';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const TOLERANCE = 1.5e-3;

afterEach(releaseTestResources);

function apply(grey: number, temperature: number, tint: number): [number, number, number] {
  const context = createTestContext(1, 1);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  const source = createTexture(context.gl, {
    width: 1,
    height: 1,
    format: 'rgba16f',
    data: new Float32Array([grey, grey, grey, 1]),
  });
  const target = createRenderTarget(context.gl, 1, 1, 'rgba16f');
  passes.whiteBalance.run(source, target, { u_temperature: temperature, u_tint: tint });
  const out = readFloat(context.gl, target);
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
}

describe('white balance pass', () => {
  test('as-shot (0, 0) is identity', () => {
    const [r, g, b] = apply(0.5, 0, 0);
    expect(r).toBeCloseTo(0.5, 3);
    expect(g).toBeCloseTo(0.5, 3);
    expect(b).toBeCloseTo(0.5, 3);
  });

  test('matches the CPU multiplier reference for a warm tint', () => {
    const grey = 0.4;
    const [mr, mg, mb] = whiteBalanceMultipliers(60, -20);
    const [r, g, b] = apply(grey, 60, -20);
    expect(Math.abs(r - grey * mr)).toBeLessThan(TOLERANCE);
    expect(Math.abs(g - grey * mg)).toBeLessThan(TOLERANCE);
    expect(Math.abs(b - grey * mb)).toBeLessThan(TOLERANCE);
  });
});
