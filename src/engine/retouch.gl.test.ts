/**
 * The retouch pass clones a source patch into the destination disc, in real
 * Chromium. A clone with no heal correction copies pixels verbatim inside the
 * disc and leaves everything outside untouched.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { createTestContext, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { createStandardPasses } from '@/engine/passes';
import { createRenderTarget, readFloat } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';

afterEach(releaseTestResources);

const N = 16;

/** Source: left half red, right half black. */
function makeSource(gl: WebGL2RenderingContext) {
  const data = new Float32Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      data[i] = x < N / 2 ? 1 : 0; // red on the left
      data[i + 3] = 1;
    }
  }
  return createTexture(gl, { width: N, height: N, format: 'rgba16f', data });
}

describe('retouch pass', () => {
  test('clone copies the source patch into the destination disc', () => {
    const { gl, capabilities } = createTestContext(N, N);
    expect(capabilities.hasFloatRenderTargets).toBe(true);
    const passes = createStandardPasses(gl);
    onCleanup(() => passes.dispose());
    const source = makeSource(gl);
    const target = createRenderTarget(gl, N, N, 'rgba16f');
    passes.retouch.run(source, target, {
      u_dst: [0.75, 0.5], // in the black (right) half
      u_radius: 0.15,
      u_src: [0.25, 0.5], // in the red (left) half
      u_feather: 0,
      u_opacity: 1,
      u_aspect: 1,
      u_heal: false,
    });
    const px = readFloat(gl, target);
    const at = (fx: number, fy: number) => {
      const x = Math.floor(fx * N);
      const y = Math.floor(fy * N);
      return px[(y * N + x) * 4] ?? NaN;
    };
    // Centre of the destination disc is cloned red.
    expect(at(0.75, 0.5)).toBeCloseTo(1, 2);
    // Well outside the disc stays black.
    expect(at(0.95, 0.5)).toBeCloseTo(0, 2);
  });
});
