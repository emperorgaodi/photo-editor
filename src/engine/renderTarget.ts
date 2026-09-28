/**
 * Offscreen render targets: a texture plus the framebuffer that draws into it.
 *
 * `PingPong` holds the two targets the render chain alternates between, so each
 * pass reads the previous pass's output without copying.
 */
import { FramebufferError } from '@/engine/errors';
import { createTexture, type TextureFormat } from '@/engine/texture';

export interface RenderTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
  readonly format: TextureFormat;
}

/**
 * Allocates a texture-backed framebuffer.
 *
 * @throws {FramebufferError} If the format cannot be rendered to on this device —
 *   notably `rgba16f` without `EXT_color_buffer_float`.
 */
export function createRenderTarget(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  format: TextureFormat,
): RenderTarget {
  const texture = createTexture(gl, { width, height, format });
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) {
    gl.deleteTexture(texture);
    throw new Error('The GPU could not allocate a framebuffer.');
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    throw new FramebufferError(format, status);
  }
  return { texture, framebuffer, width, height, format };
}

/** Releases a render target's GPU memory. */
export function deleteRenderTarget(gl: WebGL2RenderingContext, target: RenderTarget): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteTexture(target.texture);
}

/**
 * Reads 8-bit RGBA pixels. Row 0 is the target's first row; for the canvas
 * (`target` = `null`) row 0 is the bottom edge, as always in GL.
 */
export function readRgba8(
  gl: WebGL2RenderingContext,
  target: RenderTarget | null,
  width = target?.width ?? gl.drawingBufferWidth,
  height = target?.height ?? gl.drawingBufferHeight,
): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return pixels;
}

/** Reads a floating-point target's pixels at full precision. */
export function readFloat(gl: WebGL2RenderingContext, target: RenderTarget): Float32Array {
  const pixels = new Float32Array(target.width * target.height * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.FLOAT, pixels);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return pixels;
}

/**
 * Two same-sized render targets that passes alternate between.
 * Reallocates only when the requested size actually changes — never per frame.
 */
export class PingPong {
  private targets: [RenderTarget, RenderTarget] | null = null;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly format: TextureFormat,
  ) {}

  /**
   * Ensures both targets are `width` × `height`.
   * @returns `true` if GPU memory was (re)allocated.
   */
  ensureSize(width: number, height: number): boolean {
    const current = this.targets?.[0];
    if (current && current.width === width && current.height === height) return false;
    this.dispose();
    this.targets = [
      createRenderTarget(this.gl, width, height, this.format),
      createRenderTarget(this.gl, width, height, this.format),
    ];
    return true;
  }

  /** The target the next pass should draw into. */
  get write(): RenderTarget {
    return this.requireTargets()[0];
  }

  /** The target holding the most recent pass's output. */
  get read(): RenderTarget {
    return this.requireTargets()[1];
  }

  /** Makes the just-written target readable for the next pass. */
  swap(): void {
    const [write, read] = this.requireTargets();
    this.targets = [read, write];
  }

  /** Frees both targets. Safe to call repeatedly. */
  dispose(): void {
    if (!this.targets) return;
    for (const target of this.targets) deleteRenderTarget(this.gl, target);
    this.targets = null;
  }

  private requireTargets(): [RenderTarget, RenderTarget] {
    if (!this.targets) throw new Error('PingPong used before ensureSize().');
    return this.targets;
  }
}
