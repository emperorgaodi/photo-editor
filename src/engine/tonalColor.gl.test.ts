/**
 * Golden-pixel tests for the whites/blacks and vibrance/saturation passes,
 * in real Chromium (ADR-003). All operate in linear light.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import type { Pass, Uniforms } from '@/engine/pass';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const LUMA = [0.2126, 0.7152, 0.0722] as const;
type Rgb = [number, number, number];

afterEach(releaseTestResources);

/** Runs `choose(passes)` on a solid colour and returns the resulting RGB. */
function run(
  rgb: Rgb,
  choose: (passes: ReturnType<typeof createStandardPasses>) => Pass,
  uniforms: Uniforms,
): Rgb {
  const { gl } = createTestContext(1, 1);
  const passes = createStandardPasses(gl);
  onCleanup(() => passes.dispose());
  const source = createTexture(gl, {
    width: 1,
    height: 1,
    format: 'rgba16f',
    data: new Float32Array([...rgb, 1]),
  });
  const target = createRenderTarget(gl, 1, 1, 'rgba16f');
  choose(passes).run(source, target, uniforms);
  const out = readFloat(gl, target);
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
}

const grey = (v: number): Rgb => [v, v, v];
const spread = (c: Rgb): number => Math.max(...c) - Math.min(...c);

describe('whites/blacks pass', () => {
  test('is identity at 0/0', () => {
    for (const v of [0.05, 0.18, 0.6]) {
      expect(run(grey(v), (p) => p.whitesBlacks, { u_whites: 0, u_blacks: 0 })[0]).toBeCloseTo(
        v,
        3,
      );
    }
  });

  test('whites lift the brightest tones but leave midtones', () => {
    const bright = run(grey(0.6), (p) => p.whitesBlacks, { u_whites: 100, u_blacks: 0 })[0];
    const mid = run(grey(0.18), (p) => p.whitesBlacks, { u_whites: 100, u_blacks: 0 })[0];
    expect(bright).toBeGreaterThan(0.6);
    expect(mid).toBeCloseTo(0.18, 2); // the smoothstep window excludes the midtone
  });

  test('blacks lift the darkest tones', () => {
    expect(
      run(grey(0.05), (p) => p.whitesBlacks, { u_whites: 0, u_blacks: 100 })[0],
    ).toBeGreaterThan(0.05);
  });
});

describe('vibrance/saturation pass', () => {
  const color: Rgb = [0.5, 0.3, 0.2];

  test('is identity at 0/0', () => {
    const out = run(color, (p) => p.vibranceSaturation, { u_vibrance: 0, u_saturation: 0 });
    out.forEach((channel, i) => expect(channel).toBeCloseTo(color[i] as number, 3));
  });

  test('saturation -100 collapses to greyscale luminance', () => {
    const [r, g, b] = run(color, (p) => p.vibranceSaturation, {
      u_vibrance: 0,
      u_saturation: -100,
    });
    const lum = color[0] * LUMA[0] + color[1] * LUMA[1] + color[2] * LUMA[2];
    expect(r).toBeCloseTo(lum, 3);
    expect(g).toBeCloseTo(lum, 3);
    expect(b).toBeCloseTo(lum, 3);
  });

  test('positive saturation widens the channel spread', () => {
    const out = run(color, (p) => p.vibranceSaturation, { u_vibrance: 0, u_saturation: 60 });
    expect(spread(out)).toBeGreaterThan(spread(color));
  });

  test('vibrance boosts a muted colour', () => {
    const muted: Rgb = [0.4, 0.36, 0.34];
    const out = run(muted, (p) => p.vibranceSaturation, { u_vibrance: 100, u_saturation: 0 });
    expect(spread(out)).toBeGreaterThan(spread(muted));
  });
});
