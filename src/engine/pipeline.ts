/**
 * Runs an ordered list of passes over a source texture.
 *
 * Intermediate passes draw into two ping-pong targets at the working
 * resolution; only the last pass draws to the final output. Memory stays at two
 * targets no matter how many passes run (ARCHITECTURE §3).
 */
import type { GlContext } from '@/engine/glContext';
import type { ExtraTexture, Pass, Uniforms } from '@/engine/pass';
import { PingPong, type RenderTarget } from '@/engine/renderTarget';

export interface PassStep {
  pass: Pass;
  uniforms?: Uniforms;
  /** Extra samplers (e.g. a tone-curve LUT) bound at units >= 1 alongside `u_input`. */
  extraTextures?: readonly ExtraTexture[];
}

export interface RenderRequest {
  source: WebGLTexture;
  /** Working resolution for intermediate passes. */
  width: number;
  height: number;
  /** Passes in order. Must not be empty. */
  steps: readonly PassStep[];
  /** Where the last pass draws. The canvas when omitted. */
  output?: RenderTarget | null;
}

export class Pipeline {
  private readonly buffers: PingPong;

  /** @param context Supplies the GL context and the working texture format. */
  constructor(context: GlContext) {
    this.buffers = new PingPong(context.gl, context.capabilities.renderFormat);
  }

  /**
   * Renders `steps` over `source`.
   *
   * @throws {Error} If `steps` is empty.
   * @throws {FramebufferError} If working targets cannot be allocated.
   */
  render({ source, width, height, steps, output = null }: RenderRequest): void {
    const last = steps.at(-1);
    if (!last) throw new Error('Pipeline.render needs at least one pass.');

    let input = source;
    if (steps.length > 1) this.buffers.ensureSize(width, height);
    for (const step of steps.slice(0, -1)) {
      step.pass.run(input, this.buffers.write, step.uniforms, step.extraTextures);
      this.buffers.swap();
      input = this.buffers.read.texture;
    }
    last.pass.run(input, output, last.uniforms, last.extraTextures);
  }

  /** Frees the working targets. Passes are owned by the caller and disposed separately. */
  dispose(): void {
    this.buffers.dispose();
  }
}
