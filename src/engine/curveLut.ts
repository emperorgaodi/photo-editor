/**
 * Keeps the tone-curve LUT on the GPU: a 256×1 texture the `curve` pass samples.
 * Rebuilt only when the control points change, so dragging other sliders costs
 * nothing here. Framework-free (ARCHITECTURE §1).
 */
import {
  combinedCurveLut,
  CURVE_LUT_SIZE,
  evaluateCurve,
  IDENTITY_PARAMETRIC,
  isIdentityCurve,
  type ChannelCurves,
  type ParametricCurve,
} from '@/edits/curve';
import { createTexture } from '@/engine/texture';

export class CurveLut {
  private texture: WebGLTexture | null = null;
  /** Serialised points the current texture was built from. */
  private key = '';

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /**
   * Returns the LUT texture for `points`, rebuilding it only when they change.
   * The curve value is written to every channel so the shader can read `.r`.
   */
  ensure(
    curves: ChannelCurves,
    parametric: ParametricCurve = IDENTITY_PARAMETRIC,
  ): WebGLTexture {
    const key = JSON.stringify([curves, parametric]);
    if (this.texture && key === this.key) return this.texture;

    // Master (with parametric) applies to all channels; each per-channel curve is
    // then composed on top of that channel's value: channel(master(x)).
    const master = combinedCurveLut(curves.master, parametric);
    const redId = isIdentityCurve(curves.red);
    const greenId = isIdentityCurve(curves.green);
    const blueId = isIdentityCurve(curves.blue);
    const rgba = new Float32Array(CURVE_LUT_SIZE * 4);
    for (let i = 0; i < CURVE_LUT_SIZE; i++) {
      const m = master[i]!;
      rgba[i * 4] = redId ? m : evaluateCurve(curves.red, m);
      rgba[i * 4 + 1] = greenId ? m : evaluateCurve(curves.green, m);
      rgba[i * 4 + 2] = blueId ? m : evaluateCurve(curves.blue, m);
      rgba[i * 4 + 3] = 1;
    }

    // Linear filtering lets the shader read between the 256 entries smoothly.
    const texture = createTexture(this.gl, {
      width: CURVE_LUT_SIZE,
      height: 1,
      format: 'rgba16f',
      data: rgba,
      filter: 'linear',
    });
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.texture = texture;
    this.key = key;
    return texture;
  }

  /** Frees the LUT texture. */
  dispose(): void {
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.texture = null;
    this.key = '';
  }
}
