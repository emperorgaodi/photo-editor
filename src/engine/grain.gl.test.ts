/**
 * Golden-pixel tests for the film-grain pass in real Chromium (ADR-003). Grain
 * is sampled in UV space so it is deterministic and resolution-independent.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

function setup() {
  const context = createTestContext(8, 8);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Runs grain over an 8×8 mid-grey and returns the red channel of every texel. */
function apply(uniforms: { u_amount: number; u_size: number; u_roughness: number }): number[] {
  const { gl, passes } = setup();
  const data = new Float32Array(8 * 8 * 4);
  for (let i = 0; i < 8 * 8; i++) {
    data[i * 4] = 0.5;
    data[i * 4 + 1] = 0.5;
    data[i * 4 + 2] = 0.5;
    data[i * 4 + 3] = 1;
  }
  const source = createTexture(gl, { width: 8, height: 8, format: 'rgba16f', data });
  const target = createRenderTarget(gl, 8, 8, 'rgba16f');
  passes.grain.run(source, target, uniforms);
  const pixels = readFloat(gl, target);
  return Array.from({ length: 8 * 8 }, (_, i) => pixels[i * 4] ?? NaN);
}

describe('grain pass', () => {
  test('amount 0 is identity (acceptance)', () => {
    for (const red of apply({ u_amount: 0, u_size: 25, u_roughness: 50 })) {
      expect(red).toBeCloseTo(0.5, 3);
    }
  });

  test('amount > 0 perturbs pixels around the original value', () => {
    const reds = apply({ u_amount: 100, u_size: 25, u_roughness: 50 });
    const varied = reds.some((r) => Math.abs(r - 0.5) > 1e-3);
    expect(varied).toBe(true);
    // Grain is a bounded additive noise, so values stay near the mid-grey.
    for (const red of reds) expect(Math.abs(red - 0.5)).toBeLessThan(0.2);
  });

  test('is deterministic: the same settings give the same pixels', () => {
    const a = apply({ u_amount: 80, u_size: 40, u_roughness: 60 });
    const b = apply({ u_amount: 80, u_size: 40, u_roughness: 60 });
    expect(a).toEqual(b);
  });
});
