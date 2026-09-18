/**
 * Golden-pixel tests for halo-free highlights/shadows in real Chromium (ADR-003).
 * The pass weights the adjustment by a blurred luminance guide, so a step edge
 * must not ring: no pixel overshoots either plateau (the idx-M4 acceptance).
 */
import { afterEach, describe, expect, test } from 'vitest';
import { GuideTexture } from '@/engine/guideTexture';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const W = 128;
const H = 4;
const BRIGHT = 0.8;
const DARK = 0.1;
const OVERSHOOT = 2 / 255;

afterEach(releaseTestResources);

/** A horizontal step edge: left half bright, right half dark. */
function stepEdge(): Float32Array {
  const data = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = x < W / 2 ? BRIGHT : DARK;
      const i = (y * W + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 1;
    }
  }
  return data;
}

/** Runs guide + highlights/shadows over the step edge; returns row 0's red channel. */
function apply(uniforms: { u_highlights: number; u_shadows: number }): number[] {
  const context = createTestContext(W, H);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const { gl } = context;
  const passes = createStandardPasses(gl);
  const guide = new GuideTexture(context, passes);
  onCleanup(() => {
    passes.dispose();
    guide.dispose();
  });

  const source = createTexture(gl, { width: W, height: H, format: 'rgba16f', data: stepEdge() });
  const guideTex = guide.ensure(
    { texture: source, width: W, height: H },
    { width: W, height: H },
    null,
    'k',
  );
  const target = createRenderTarget(gl, W, H, 'rgba16f');
  passes.toneHs.run(source, target, uniforms, [{ name: 'u_guide', texture: guideTex, unit: 1 }]);
  const pixels = readFloat(gl, target);
  return Array.from({ length: W }, (_, x) => pixels[x * 4] ?? NaN);
}

describe('highlights/shadows pass', () => {
  test('both zero is identity', () => {
    const row = apply({ u_highlights: 0, u_shadows: 0 });
    expect(row[0]).toBeCloseTo(BRIGHT, 2);
    expect(row[W - 1]).toBeCloseTo(DARK, 2);
  });

  test('shadows lift the dark side without overshooting either plateau (no halo)', () => {
    const row = apply({ u_highlights: 0, u_shadows: 80 });
    expect(row[W - 1]).toBeGreaterThan(DARK + 0.05); // deep dark lifted
    expect(row[0]).toBeCloseTo(BRIGHT, 2); // deep bright unchanged
    for (const v of row) {
      expect(v).toBeLessThanOrEqual(BRIGHT + OVERSHOOT); // never rings above the bright plateau
      expect(v).toBeGreaterThanOrEqual(DARK - OVERSHOOT); // never dips below the dark plateau
    }
  });

  test('highlights recover the bright side without overshooting (no halo)', () => {
    const row = apply({ u_highlights: -80, u_shadows: 0 });
    expect(row[0]).toBeLessThan(BRIGHT - 0.05); // deep bright pulled down
    expect(row[W - 1]).toBeCloseTo(DARK, 2); // deep dark unchanged
    for (const v of row) {
      expect(v).toBeLessThanOrEqual(BRIGHT + OVERSHOOT);
      expect(v).toBeGreaterThanOrEqual(DARK - OVERSHOOT);
    }
  });
});
