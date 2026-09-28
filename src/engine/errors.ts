/**
 * Typed errors raised by the render engine.
 *
 * Each carries enough detail to explain the failure without a debugger — GPU
 * failures are otherwise silent (`gl.getError()` returns a bare enum).
 */

/** The browser or device cannot create a WebGL2 context. */
export class WebGLUnavailableError extends Error {
  override name = 'WebGLUnavailableError';

  constructor() {
    super('WebGL2 is not available. Try a current version of Chrome, Edge, Firefox or Safari.');
  }
}

/** Which step of building a GPU program failed. */
export type ShaderStage = 'vertex' | 'fragment' | 'link';

/** A shader failed to compile or a program failed to link. */
export class ShaderError extends Error {
  override name = 'ShaderError';

  /**
   * @param passName The pass whose program failed, e.g. `passthrough`.
   * @param stage Where it failed.
   * @param log The driver's info log, which names the offending line.
   */
  constructor(
    readonly passName: string,
    readonly stage: ShaderStage,
    readonly log: string,
  ) {
    super(`Pass "${passName}" failed at ${stage} stage: ${log.trim() || '(no log)'}`);
  }
}

/** A framebuffer could not be completed, usually an unsupported texture format. */
export class FramebufferError extends Error {
  override name = 'FramebufferError';

  /**
   * @param format The attached texture format.
   * @param status The value returned by `checkFramebufferStatus`.
   */
  constructor(
    readonly format: string,
    readonly status: number,
  ) {
    super(`Framebuffer with ${format} attachment is incomplete (status 0x${status.toString(16)}).`);
  }
}

/** An image is larger than the GPU's maximum texture size. */
export class TextureTooLargeError extends Error {
  override name = 'TextureTooLargeError';

  constructor(
    readonly width: number,
    readonly height: number,
    readonly maxTextureSize: number,
  ) {
    super(`A ${width}×${height} texture exceeds this GPU's limit of ${maxTextureSize}px per side.`);
  }
}
