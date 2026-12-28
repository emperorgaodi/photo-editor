/**
 * Keeps the open photo's pixels on the GPU in linear light.
 *
 * Converting from sRGB is the first step of every render but only needs to
 * happen when the photo changes, so the result is cached by key and every frame
 * after that starts from it (ARCHITECTURE §2 and §4).
 */
import type { GlContext } from '@/engine/glContext';
import type { StandardPasses } from '@/engine/passes';
import { createRenderTarget, deleteRenderTarget, type RenderTarget } from '@/engine/renderTarget';
import { uploadImageBitmap, uploadRaw16 } from '@/engine/texture';

interface CacheEntry {
  key: string;
  target: RenderTarget;
  hasMipmaps: boolean;
}

export class LinearSourceCache {
  private entry: CacheEntry | null = null;

  /**
   * @param context GL context; its `renderFormat` decides the cached precision.
   * @param passes Supplies the sRGB → linear conversion.
   */
  constructor(
    private readonly context: GlContext,
    private readonly passes: StandardPasses,
  ) {}

  /** The cached linear texture, or `null` if nothing is loaded. */
  get current(): RenderTarget | null {
    return this.entry?.target ?? null;
  }

  /**
   * Returns the linear-light texture for `key`, converting `bitmap` only when
   * `key` differs from the cached one. The previous photo's texture is freed
   * first, so peak GPU memory holds one photo, not two.
   *
   * @param key Identifies the image contents, e.g. a photo id.
   * @param bitmap Decoded, upright sRGB pixels. Not closed here — the caller owns it.
   * @throws {TextureTooLargeError} If the bitmap exceeds the GPU's texture limit.
   * @throws {FramebufferError} If the working format cannot be rendered to.
   */
  load(key: string, bitmap: ImageBitmap): RenderTarget {
    if (this.entry?.key === key) return this.entry.target;
    this.release();

    const { gl, capabilities } = this.context;
    const encoded = uploadImageBitmap(gl, bitmap);
    let target: RenderTarget | null = null;
    try {
      target = createRenderTarget(gl, bitmap.width, bitmap.height, capabilities.renderFormat);
      this.passes.srgbToLinear.run(encoded, target);
      this.entry = { key, target, hasMipmaps: this.buildMipmaps(target) };
      return target;
    } catch (error) {
      if (target) deleteRenderTarget(gl, target);
      throw error;
    } finally {
      gl.deleteTexture(encoded);
    }
  }

  /**
   * Loads linear 16-bit RAW pixels directly onto the GPU, bypassing the
   * sRGB→linear conversion step.
   *
   * @param key     Identifies the image (e.g. a photo id + decode fingerprint).
   * @param pixels  Uint16Array RGB interleaved, from `decodeRaw()`.
   * @throws {TextureTooLargeError} If the dimensions exceed the GPU limit.
   */
  loadRaw(key: string, pixels: Uint16Array, width: number, height: number): RenderTarget {
    if (this.entry?.key === key) return this.entry.target;
    this.release();

    const { gl, capabilities } = this.context;
    const encoded = uploadRaw16(gl, pixels, width, height);
    let target: RenderTarget | null = null;
    try {
      // Pixels are already linear — copy into the render target without gamma.
      target = createRenderTarget(gl, width, height, capabilities.renderFormat);
      this.passes.passthrough.run(encoded, target);
      this.entry = { key, target, hasMipmaps: this.buildMipmaps(target) };
      return target;
    } catch (error) {
      if (target) deleteRenderTarget(gl, target);
      throw error;
    } finally {
      gl.deleteTexture(encoded);
    }
  }

  /**
   * Runs `draw` with the photo sampled through its mipmaps, so a render at a fraction
   * of the photo's size averages its pixels instead of skipping most of them.
   */
  withMinification<T>(draw: () => T): T {
    if (!this.entry?.hasMipmaps) return draw();
    const { gl } = this.context;
    const { texture } = this.entry.target;
    const setMinFilter = (filter: number) => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };
    setMinFilter(gl.LINEAR_MIPMAP_LINEAR);
    try {
      return draw();
    } finally {
      setMinFilter(gl.LINEAR);
    }
  }

  /** Builds the photo's mipmaps. `false` if the GPU refuses, and previews go without. */
  private buildMipmaps(target: RenderTarget): boolean {
    const { gl } = this.context;
    while (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()); // Drop older errors.
    gl.bindTexture(gl.TEXTURE_2D, target.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return gl.getError() === gl.NO_ERROR;
  }

  /** Frees the cached texture. The next `load` converts again. */
  release(): void {
    if (!this.entry) return;
    deleteRenderTarget(this.context.gl, this.entry.target);
    this.entry = null;
  }
}
