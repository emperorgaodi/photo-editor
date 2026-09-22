/**
 * The GPU mask passes must match the pure CPU coverage maths (edits/mask.ts) at
 * pixel centres, in real Chromium.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { linearCoverage, radialCoverage, type LinearMask, type RadialMask } from '@/edits/mask';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

const N = 16;

function setup() {
  const context = createTestContext(N, N);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  // A dummy input; the mask passes ignore it.
  const dummy = createTexture(context.gl, {
    width: 1,
    height: 1,
    format: 'rgba16f',
    data: new Float32Array([0, 0, 0, 1]),
  });
  return { ...context, passes, dummy };
}

describe('mask passes match the CPU maths', () => {
  test('linear', () => {
    const mask: LinearMask = { kind: 'linear', p0: { x: 0.2, y: 0.3 }, p1: { x: 0.8, y: 0.7 } };
    const { gl, passes, dummy } = setup();
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.maskLinear.run(dummy, target, {
      u_p0: [mask.p0.x, mask.p0.y],
      u_p1: [mask.p1.x, mask.p1.y],
    });
    const px = readFloat(gl, target);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const uvx = (x + 0.5) / N;
        const uvy = (y + 0.5) / N;
        expect(px[(y * N + x) * 4] ?? NaN).toBeCloseTo(linearCoverage(mask, uvx, uvy), 2);
      }
    }
  });

  test('radial', () => {
    const mask: RadialMask = {
      kind: 'radial',
      center: { x: 0.5, y: 0.5 },
      radiusX: 0.35,
      radiusY: 0.2,
      rotation: 0.4,
      feather: 0.6,
    };
    const { gl, passes, dummy } = setup();
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.maskRadial.run(dummy, target, {
      u_center: [mask.center.x, mask.center.y],
      u_radius: [mask.radiusX, mask.radiusY],
      u_rotation: mask.rotation,
      u_feather: mask.feather,
    });
    const px = readFloat(gl, target);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const uvx = (x + 0.5) / N;
        const uvy = (y + 0.5) / N;
        expect(px[(y * N + x) * 4] ?? NaN).toBeCloseTo(radialCoverage(mask, uvx, uvy), 2);
      }
    }
  });
});
