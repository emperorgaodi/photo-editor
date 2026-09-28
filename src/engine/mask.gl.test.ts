/**
 * The GPU mask passes must match the pure CPU coverage maths (edits/mask.ts) at
 * pixel centres, in real Chromium.
 */
import { afterEach, describe, expect, test } from 'vitest';
import {
  brushCoverage,
  brushDabTexels,
  colorRangeCoverage,
  linearCoverage,
  luminanceCoverage,
  radialCoverage,
  MAX_BRUSH_DABS,
  type BrushMask,
  type ColorRangeMask,
  type LinearMask,
  type LuminanceMask,
  type RadialMask,
} from '@/edits/mask';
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

  test('luminance', () => {
    const mask: LuminanceMask = { kind: 'luminance', range: [0.3, 0.7], feather: 0.15 };
    const { gl, passes } = setup();
    // A horizontal grey ramp: luminance = x/(N-1).
    const data = new Float32Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = x / (N - 1);
        const i = (y * N + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 1;
      }
    }
    const source = createTexture(gl, { width: N, height: N, format: 'rgba16f', data });
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.maskLuminance.run(source, target, {
      u_range: [mask.range[0], mask.range[1]],
      u_feather: mask.feather,
    });
    const px = readFloat(gl, target);
    for (let x = 0; x < N; x++) {
      expect(px[x * 4] ?? NaN).toBeCloseTo(luminanceCoverage(mask, x / (N - 1)), 2);
    }
  });

  test('colour range', () => {
    const mask: ColorRangeMask = {
      kind: 'colorRange',
      color: [0.5, 0.5, 0.5],
      tolerance: 0.2,
      feather: 0.2,
    };
    const { gl, passes } = setup();
    // A horizontal grey ramp: colour (v,v,v), v = x/(N-1).
    const data = new Float32Array(N * N * 4);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = x / (N - 1);
        const i = (y * N + x) * 4;
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 1;
      }
    }
    const source = createTexture(gl, { width: N, height: N, format: 'rgba16f', data });
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.maskColorRange.run(source, target, {
      u_color: mask.color,
      u_tolerance: mask.tolerance,
      u_feather: mask.feather,
    });
    const px = readFloat(gl, target);
    for (let x = 0; x < N; x++) {
      const v = x / (N - 1);
      expect(px[x * 4] ?? NaN).toBeCloseTo(colorRangeCoverage(mask, v, v, v), 2);
    }
  });

  test('brush', () => {
    const mask: BrushMask = {
      kind: 'brush',
      dabs: [
        { x: 0.35, y: 0.4, radius: 0.25, erase: false },
        { x: 0.65, y: 0.6, radius: 0.2, erase: true },
      ],
      feather: 0.5,
    };
    const { gl, passes, dummy } = setup();
    const { data, count } = brushDabTexels(mask);
    const dabTex = createTexture(gl, {
      width: MAX_BRUSH_DABS,
      height: 1,
      format: 'rgba16f',
      data,
      filter: 'nearest',
    });
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.maskBrush.run(dummy, target, { u_dabCount: count, u_feather: mask.feather }, [
      { name: 'u_dabs', texture: dabTex, unit: 1 },
    ]);
    const px = readFloat(gl, target);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const uvx = (x + 0.5) / N;
        const uvy = (y + 0.5) / N;
        expect(px[(y * N + x) * 4] ?? NaN).toBeCloseTo(brushCoverage(mask, uvx, uvy), 2);
      }
    }
  });
});
