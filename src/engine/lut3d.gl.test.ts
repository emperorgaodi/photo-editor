/**
 * Golden-pixel tests for the 3D `.cube` LUT look pass in real Chromium. An
 * identity 2³ LUT is a passthrough (its nodes are exactly 0 and 1, so trilinear
 * interp is exact); an inverting LUT flips light and dark.
 */
import { afterEach, describe, expect, test } from 'vitest';
import type { CubeLut } from '@/edits/cubeLut';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { Lut3d } from '@/engine/lut3d';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

/** A 2³ LUT whose value at node (r,g,b) is `f(r,g,b)`; red axis fastest. */
function cube2(f: (r: number, g: number, b: number) => [number, number, number]): CubeLut {
  const data = new Float32Array(2 * 2 * 2 * 3);
  let i = 0;
  for (let b = 0; b < 2; b++) {
    for (let g = 0; g < 2; g++) {
      for (let r = 0; r < 2; r++) {
        const [vr, vg, vb] = f(r, g, b);
        data[i++] = vr;
        data[i++] = vg;
        data[i++] = vb;
      }
    }
  }
  return { size: 2, data, domainMin: [0, 0, 0], domainMax: [1, 1, 1] };
}

function setup() {
  const context = createTestContext(2, 2);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  const lut3d = new Lut3d(context.gl);
  onCleanup(() => {
    passes.dispose();
    lut3d.dispose();
  });
  return { ...context, passes, lut3d };
}

/** Runs the LUT pass on a solid grey and returns [r,g,b] (linear). */
function apply(grey: number, cube: CubeLut): [number, number, number] {
  const { gl, passes, lut3d } = setup();
  const source = createTexture(gl, {
    width: 2,
    height: 2,
    format: 'rgba16f',
    data: new Float32Array(Array.from({ length: 4 }, () => [grey, grey, grey, 1]).flat()),
  });
  const target = createRenderTarget(gl, 2, 2, 'rgba16f');
  passes.lut3d.run(
    source,
    target,
    { u_domainMin: cube.domainMin, u_domainMax: cube.domainMax, u_size: cube.size },
    [{ name: 'u_lut', texture: lut3d.ensure(cube), unit: 1, target: gl.TEXTURE_3D }],
  );
  const p = readFloat(gl, target);
  return [p[0] ?? NaN, p[1] ?? NaN, p[2] ?? NaN];
}

const IDENTITY = cube2((r, g, b) => [r, g, b]);
const INVERT = cube2((r, g, b) => [1 - r, 1 - g, 1 - b]);

describe('lut3d pass', () => {
  test('an identity LUT is a passthrough (acceptance)', () => {
    for (const grey of [0, 0.25, 0.5, 0.75, 1]) {
      const [r] = apply(grey, IDENTITY);
      expect(r).toBeCloseTo(grey, 2);
    }
  });

  test('an inverting LUT flips light and dark (monotonically)', () => {
    const dark = apply(0.2, INVERT)[0];
    const light = apply(0.8, INVERT)[0];
    expect(dark).toBeGreaterThan(light); // the darker input becomes lighter
    // A mid grey maps near its sRGB-space complement (well above black).
    expect(apply(0.5, INVERT)[0]).toBeGreaterThan(0.0);
  });
});
