/**
 * Golden-pixel tests for the local-contrast pass (Clarity/Texture) in real
 * Chromium (ADR-003). Unsharp on a blurred luminance guide: a positive amount
 * exaggerates the difference between a pixel and its blurred neighbourhood.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { GuideTexture } from '@/engine/guideTexture';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const W = 64;
const H = 4;

afterEach(releaseTestResources);

/** A midtone field with one brighter column, so it has local detail to enhance. */
function detailField(): Float32Array {
  const data = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = x === W / 2 ? 0.6 : 0.4;
      const i = (y * W + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 1;
    }
  }
  return data;
}

function run(amount: number): { bright: number; flat: number } {
  const context = createTestContext(W, H);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const { gl } = context;
  const passes = createStandardPasses(gl);
  const guide = new GuideTexture(context, passes);
  onCleanup(() => {
    passes.dispose();
    guide.dispose();
  });

  const source = createTexture(gl, { width: W, height: H, format: 'rgba16f', data: detailField() });
  const guideTex = guide.ensure(
    { texture: source, width: W, height: H },
    { width: W, height: H },
    null,
    'k',
  );
  const target = createRenderTarget(gl, W, H, 'rgba16f');
  passes.localContrast.run(source, target, { u_amount: amount }, [
    { name: 'u_guide', texture: guideTex, unit: 1 },
  ]);
  const pixels = readFloat(gl, target);
  const at = (x: number) => pixels[x * 4] ?? NaN;
  return { bright: at(W / 2), flat: at(2) };
}

describe('local-contrast pass', () => {
  test('amount 0 is identity', () => {
    const { bright, flat } = run(0);
    expect(bright).toBeCloseTo(0.6, 2);
    expect(flat).toBeCloseTo(0.4, 2);
  });

  test('positive amount pushes the detail pixel above its original value', () => {
    // The bright column sits above its blurred neighbourhood, so clarity lifts it.
    expect(run(80).bright).toBeGreaterThan(0.6);
  });

  test('negative amount softens the detail pixel toward its neighbourhood', () => {
    expect(run(-80).bright).toBeLessThan(0.6);
  });
});
