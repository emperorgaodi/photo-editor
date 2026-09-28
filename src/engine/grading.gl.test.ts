/**
 * Golden-pixel tests for the colour-grading pass (OKLCH, ADR-002) in real
 * Chromium. Region order is shadows, midtones, highlights.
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

function apply(
  grey: number,
  uniforms: { u_hue: number[]; u_sat: number[]; u_lum: number[] },
): [number, number, number] {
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
  passes.grading.run(source, target, uniforms);
  const p = readFloat(gl, target);
  return [p[0] ?? NaN, p[1] ?? NaN, p[2] ?? NaN];
}

const spread = ([r, g, b]: [number, number, number]) => Math.max(r, g, b) - Math.min(r, g, b);

describe('grading pass', () => {
  test('all-zero saturation/luminance is identity (acceptance)', () => {
    const out = apply(0.5, { u_hue: [40, 200, 90], u_sat: [0, 0, 0], u_lum: [0, 0, 0] });
    for (const c of out) expect(c).toBeCloseTo(0.5, 2);
  });

  test('tints a neutral grey (adds chroma where HSL would not)', () => {
    // Shadow tint at hue 40 on a mid-grey: shadow weight is non-zero so the grey
    // picks up colour even though it started achromatic.
    const out = apply(0.25, { u_hue: [40, 0, 0], u_sat: [100, 0, 0], u_lum: [0, 0, 0] });
    expect(spread(out)).toBeGreaterThan(0.01);
  });

  test('highlight luminance up brightens a light grey', () => {
    const out = apply(0.8, { u_hue: [0, 0, 0], u_sat: [0, 0, 0], u_lum: [0, 0, 100] });
    const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    expect(lum).toBeGreaterThan(0.8);
  });

  test('shadow tint barely touches a bright pixel', () => {
    const bright = apply(0.95, { u_hue: [40, 0, 0], u_sat: [100, 0, 0], u_lum: [0, 0, 0] });
    // At L≈0.95 the shadow weight (1-L)^2 is tiny, so chroma stays low.
    expect(spread(bright)).toBeLessThan(0.03);
  });
});
