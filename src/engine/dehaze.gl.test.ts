/**
 * Golden-pixel tests for the dehaze pass (dark-channel prior) in real Chromium
 * (ADR-003). A hazy field has a bright, low-contrast veil (high dark channel);
 * dehaze should stretch its tones apart, darkening the veil.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { GuideTexture } from '@/engine/guideTexture';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

const W = 32;
const H = 4;

afterEach(releaseTestResources);

/** A hazy grey field: bright with a high dark channel (all channels near 0.6). */
function hazyField(): Float32Array {
  const data = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = 0.6;
    data[i * 4 + 1] = 0.6;
    data[i * 4 + 2] = 0.6;
    data[i * 4 + 3] = 1;
  }
  return data;
}

function apply(amount: number): number {
  const context = createTestContext(W, H);
  expect(context.capabilities.hasFloatRenderTargets).toBe(true);
  const { gl } = context;
  const passes = createStandardPasses(gl);
  const haze = new GuideTexture(context, passes, 0.005, passes.minChannel);
  onCleanup(() => {
    passes.dispose();
    haze.dispose();
  });

  const source = createTexture(gl, { width: W, height: H, format: 'rgba16f', data: hazyField() });
  const hazeTex = haze.ensure(
    { texture: source, width: W, height: H },
    { width: W, height: H },
    null,
    'k',
  );
  const target = createRenderTarget(gl, W, H, 'rgba16f');
  passes.dehaze.run(source, target, { u_amount: amount }, [
    { name: 'u_haze', texture: hazeTex, unit: 1 },
  ]);
  return readFloat(gl, target)[0] ?? NaN;
}

describe('dehaze pass', () => {
  test('amount 0 is identity', () => {
    expect(apply(0)).toBeCloseTo(0.6, 2);
  });

  test('positive amount darkens the bright veil (removes haze)', () => {
    // A bright hazy value (0.6 < 1) is pushed away from white, i.e. darker.
    expect(apply(80)).toBeLessThan(0.6);
  });

  test('negative amount lifts toward white (adds haze)', () => {
    expect(apply(-80)).toBeGreaterThan(0.6);
  });
});
