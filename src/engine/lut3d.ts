/**
 * Keeps a parsed `.cube` LUT on the GPU as an N×N×N RGB 3D texture, re-uploaded
 * only when a different LUT is loaded. Sampled by `lut3d.frag`. Framework-free.
 */
import type { CubeLut } from '@/edits/cubeLut';

export class Lut3d {
  private texture: WebGLTexture | null = null;
  /** The CubeLut the current texture was built from (identity compare). */
  private key: CubeLut | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Returns the 3D texture for `lut`, rebuilding it only when `lut` changes. */
  ensure(lut: CubeLut): WebGLTexture {
    if (this.texture && this.key === lut) return this.texture;
    const { gl } = this;
    const texture = gl.createTexture();
    if (!texture) throw new Error('The GPU could not allocate the LUT texture.');

    const n = lut.size;
    gl.bindTexture(gl.TEXTURE_3D, texture);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    // RGB16F is texture-filterable in core WebGL2; FLOAT data is converted on upload.
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, n, n, n, 0, gl.RGB, gl.FLOAT, lut.data);
    gl.bindTexture(gl.TEXTURE_3D, null);

    if (this.texture) gl.deleteTexture(this.texture);
    this.texture = texture;
    this.key = lut;
    return texture;
  }

  /** Frees the LUT texture. */
  dispose(): void {
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.texture = null;
    this.key = null;
  }
}
