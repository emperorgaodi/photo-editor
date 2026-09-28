/**
 * Golden-pixel tests for the per-band HSL pass (OKLCH, ADR-002) in real Chromium.
 * Band order matches hsl.frag: [red, orange, yellow, green, aqua, blue, purple,
 * magenta].
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

const ZERO8 = [0, 0, 0, 0, 0, 0, 0, 0];

function setup() {
  const context = createTestContext(2, 2);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const passes = createStandardPasses(context.gl);
  onCleanup(() => passes.dispose());
  return { ...context, passes };
}

/** Runs the HSL pass over a 2×2 fill of `rgb` and returns the first texel's RGB. */
function apply(
  rgb: [number, number, number],
  uniforms: { u_hue: number[]; u_sat: number[]; u_lum: number[] },
): [number, number, number] {
  const { gl, passes } = setup();
  const data = new Float32Array(2 * 2 * 4);
  for (let i = 0; i < 4; i++) {
    data[i * 4] = rgb[0];
    data[i * 4 + 1] = rgb[1];
    data[i * 4 + 2] = rgb[2];
    data[i * 4 + 3] = 1;
  }
  const source = createTexture(gl, { width: 2, height: 2, format: 'rgba16f', data });
  const target = createRenderTarget(gl, 2, 2, 'rgba16f');
  passes.hsl.run(source, target, uniforms);
  const p = readFloat(gl, target);
  return [p[0] ?? NaN, p[1] ?? NaN, p[2] ?? NaN];
}

const RED: [number, number, number] = [0.5, 0.08, 0.08];
const spread = ([r, g, b]: [number, number, number]) => Math.max(r, g, b) - Math.min(r, g, b);

describe('hsl pass', () => {
  test('all-zero is identity (acceptance)', () => {
    const out = apply(RED, { u_hue: ZERO8, u_sat: ZERO8, u_lum: ZERO8 });
    expect(out[0]).toBeCloseTo(RED[0], 2);
    expect(out[1]).toBeCloseTo(RED[1], 2);
    expect(out[2]).toBeCloseTo(RED[2], 2);
  });

  test('negative red saturation desaturates a red pixel', () => {
    const sat = [-100, 0, 0, 0, 0, 0, 0, 0];
    const out = apply(RED, { u_hue: ZERO8, u_sat: sat, u_lum: ZERO8 });
    expect(spread(out)).toBeLessThan(spread(RED) * 0.5);
  });

  test('a red pixel is untouched by the blue band', () => {
    const sat = [0, 0, 0, 0, 0, -100, 0, 0]; // blue band only
    const out = apply(RED, { u_hue: ZERO8, u_sat: sat, u_lum: ZERO8 });
    expect(out[0]).toBeCloseTo(RED[0], 2);
    expect(out[1]).toBeCloseTo(RED[1], 2);
    expect(out[2]).toBeCloseTo(RED[2], 2);
  });

  test('red luminance up brightens a red pixel', () => {
    const lum = [100, 0, 0, 0, 0, 0, 0, 0];
    const out = apply(RED, { u_hue: ZERO8, u_sat: ZERO8, u_lum: lum });
    const before = 0.2126 * RED[0] + 0.7152 * RED[1] + 0.0722 * RED[2];
    const after = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
    expect(after).toBeGreaterThan(before);
  });

  test('red hue shift moves the pixel toward another hue', () => {
    const hue = [100, 0, 0, 0, 0, 0, 0, 0];
    const out = apply(RED, { u_hue: hue, u_sat: ZERO8, u_lum: ZERO8 });
    // The green/blue balance changes when the hue rotates.
    expect(Math.abs(out[1] - RED[1]) + Math.abs(out[2] - RED[2])).toBeGreaterThan(0.01);
  });
});
