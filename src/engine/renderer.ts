/**
 * Everything GPU-side behind the editor canvas: context, compiled passes, the
 * cached linear photo and the pipeline — rebuilt if the browser takes the GPU
 * context away (ARCHITECTURE §10).
 *
 * Framework-free. The app decides *when* to render; this decides *how*.
 */
import { createGlContext, type GlCapabilities, type GlContext } from '@/engine/glContext';
import { LinearSourceCache } from '@/engine/linearSource';
import { createStandardPasses, ditherAmountFor, type StandardPasses } from '@/engine/passes';
import { Pipeline } from '@/engine/pipeline';
import { createRenderTarget, deleteRenderTarget, readRgba8 } from '@/engine/renderTarget';
import { uvTransform, type Size, type View } from '@/engine/view';

/** An sRGB-encoded colour, each channel 0..1. */
export type Rgb = readonly [number, number, number];

export interface RendererCallbacks {
  /** The GPU context was lost; drawing is paused until it is restored. */
  onContextLost?: () => void;
  /** The context is back but empty: call `setImage` again to show the photo. */
  onContextRestored?: () => void;
  /** The context came back but resources could not be recreated. */
  onRestoreFailed?: (error: unknown) => void;
}

interface GpuResources {
  context: GlContext;
  passes: StandardPasses;
  source: LinearSourceCache;
  pipeline: Pipeline;
}

function createResources(canvas: HTMLCanvasElement): GpuResources {
  const context = createGlContext(canvas);
  const passes = createStandardPasses(context.gl);
  return {
    context,
    passes,
    source: new LinearSourceCache(context, passes),
    pipeline: new Pipeline(context),
  };
}

function clearCanvas(gl: WebGL2RenderingContext, [red, green, blue]: Rgb): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.clearColor(red, green, blue, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

export class Renderer {
  private resources: GpuResources | null;
  private image: Size | null = null;
  private conversions = 0;

  /**
   * @param canvas The canvas to draw into. Its `width`/`height` are the drawing
   *   resolution and are managed by the caller.
   * @param callbacks Notified about GPU context loss and recovery.
   * @throws {WebGLUnavailableError} If WebGL2 is unavailable.
   * @throws {ShaderError} If a built-in shader fails to compile.
   */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: RendererCallbacks = {},
  ) {
    this.resources = createResources(canvas);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  /** GPU capabilities, or `null` while the context is lost. */
  get capabilities(): GlCapabilities | null {
    return this.resources?.context.capabilities ?? null;
  }

  /** Size of the loaded photo in source pixels, or `null`. */
  get imageSize(): Size | null {
    return this.image;
  }

  /**
   * How many times a photo has been converted to linear light and uploaded.
   * Zooming and panning must never increase it.
   */
  get conversionCount(): number {
    return this.conversions;
  }

  /**
   * Loads a photo. Re-uploads only when `key` changes.
   *
   * @param key Identifies the image contents, e.g. a photo id.
   * @param bitmap Decoded sRGB pixels. Not closed here — the caller owns it.
   * @throws {Error} While the GPU context is lost; wait for `onContextRestored`.
   * @throws {TextureTooLargeError} If the bitmap exceeds the GPU's texture limit.
   */
  setImage(key: string, bitmap: ImageBitmap): void {
    const resources = this.requireResources();
    const previous = resources.source.current;
    if (resources.source.load(key, bitmap) !== previous) this.conversions += 1;
    this.image = { width: bitmap.width, height: bitmap.height };
  }

  /** Unloads the photo and frees its GPU memory. */
  clearImage(): void {
    this.resources?.source.release();
    this.image = null;
  }

  /**
   * Draws the photo under `view`, or just the background if none is loaded.
   * Does nothing while the context is lost.
   *
   * @param view Zoom and position.
   * @param background Colour around the image, sRGB-encoded.
   */
  render(view: View, background: Rgb): void {
    const resources = this.resources;
    if (!resources || resources.context.gl.isContextLost()) return;

    const { gl } = resources.context;
    const source = resources.source.current;
    if (!source || !this.image) {
      clearCanvas(gl, background);
      return;
    }

    const viewport = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
    resources.pipeline.render({
      source: source.texture,
      width: source.width,
      height: source.height,
      steps: [
        {
          pass: resources.passes.linearToSrgb,
          uniforms: {
            u_ditherAmount: ditherAmountFor(null),
            u_uvTransform: uvTransform(view, viewport, this.image),
            u_background: background,
          },
        },
      ],
    });
  }

  /**
   * Renders the photo at its full loaded resolution, ignoring zoom, and reads it
   * back as 8-bit sRGB pixels, top row first. The target is freed before returning
   * (ARCHITECTURE §4: exports never reuse preview buffers).
   *
   * @throws {Error} If no photo is loaded or the context is lost.
   * @throws {FramebufferError} If the full-size target cannot be allocated.
   */
  readImage(): ImageData {
    const resources = this.requireResources();
    const source = resources.source.current;
    if (!source || !this.image) throw new Error('There is no photo to export.');

    const { gl } = resources.context;
    const target = createRenderTarget(gl, source.width, source.height, 'rgba8');
    try {
      resources.pipeline.render({
        source: source.texture,
        width: source.width,
        height: source.height,
        output: target,
        steps: [
          {
            pass: resources.passes.linearToSrgb,
            uniforms: { u_ditherAmount: ditherAmountFor(target), u_background: [0, 0, 0] },
          },
        ],
      });
      // readPixels always allocates a plain ArrayBuffer; wrap it without copying.
      const pixels = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
      // Offscreen targets keep image row 0 at texture row 0, so no flip is needed.
      return new ImageData(new Uint8ClampedArray(pixels.buffer), source.width, source.height);
    } finally {
      deleteRenderTarget(gl, target);
    }
  }

  /** Frees all GPU resources and stops listening for context events. */
  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const resources = this.resources;
    this.resources = null;
    this.image = null;
    if (!resources || resources.context.gl.isContextLost()) return;
    resources.source.release();
    resources.pipeline.dispose();
    resources.passes.dispose();
  }

  private requireResources(): GpuResources {
    if (!this.resources) throw new Error('The GPU context is lost; wait for it to be restored.');
    return this.resources;
  }

  private readonly handleContextLost = (event: Event): void => {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    // Every GPU object is already invalid; there is nothing to delete.
    this.resources = null;
    this.image = null;
    this.callbacks.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    try {
      this.resources = createResources(this.canvas);
    } catch (error) {
      this.callbacks.onRestoreFailed?.(error);
      return;
    }
    this.callbacks.onContextRestored?.();
  };
}
