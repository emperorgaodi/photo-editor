/**
 * Builds and caches the blurred-luminance guide for halo-free highlights/shadows
 * (ARCHITECTURE §"Halo-free tone"). The guide is the geometry-applied source,
 * downscaled, reduced to Rec.709 luminance and blurred with a separable Gaussian.
 *
 * It is built at a fixed modest resolution keyed by (source, geometry) — not by
 * the render path — so preview, export, histogram and split all sample the same
 * guide and agree. Rebuilt only when the photo or its geometry changes, so moving
 * the highlights/shadows sliders costs nothing here. Framework-free.
 */
import type { GlContext } from '@/engine/glContext';
import type { Pass } from '@/engine/pass';
import type { StandardPasses } from '@/engine/passes';
import type { PassStep } from '@/engine/pipeline';
import { createRenderTarget, deleteRenderTarget, type RenderTarget } from '@/engine/renderTarget';
import type { Size } from '@/engine/view';

/** Longest edge of the guide texture. Enough to represent a 2% blur cheaply. */
const GUIDE_MAX_EDGE = 512;
/** Default per-tap blur offset in UV space; 4 taps × this ≈ 2% of the frame (coarse). */
export const COARSE_SPACING = 0.005;
/** Fine guide spacing for Texture: 4 taps × this ≈ 0.4% of the frame. */
export const FINE_SPACING = 0.001;

/** Largest size keeping `size`'s aspect ratio whose sides fit within `maxSide`. */
function fitWithin(size: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / size.width, maxSide / size.height);
  return {
    width: Math.max(1, Math.floor(size.width * scale)),
    height: Math.max(1, Math.floor(size.height * scale)),
  };
}

export class GuideTexture {
  private a: RenderTarget | null = null;
  private b: RenderTarget | null = null;
  private key = '';

  /**
   * @param spacing Per-tap blur offset in UV space (COARSE_SPACING for the h/s + clarity guide).
   * @param reduce The pass that reduces colour to the scalar being blurred; defaults
   *   to luminance. Pass the min-channel pass for the dehaze haze guide.
   */
  constructor(
    private readonly context: GlContext,
    private readonly passes: StandardPasses,
    private readonly spacing: number = COARSE_SPACING,
    private readonly reduce: Pass = passes.luminance,
  ) {}

  /**
   * Returns the blurred-luminance guide for the current photo/geometry, rebuilding
   * it only when `key` changes.
   *
   * @param source The linear source texture and its size.
   * @param output The geometry-applied (displayed) image size.
   * @param geometryStep The geometry pass step, or null for identity geometry.
   * @param key Identifies the source + geometry the guide depends on.
   */
  ensure(
    source: { texture: WebGLTexture; width: number; height: number },
    output: Size,
    geometryStep: PassStep | null,
    key: string,
  ): WebGLTexture {
    const size = fitWithin(output, GUIDE_MAX_EDGE);
    this.resize(size);
    const a = this.a!;
    const b = this.b!;
    if (key === this.key) return b.texture;

    // 1. Geometry-applied (or plain) source, downscaled into A.
    if (geometryStep) {
      geometryStep.pass.run(source.texture, a, geometryStep.uniforms, geometryStep.extraTextures);
    } else {
      this.passes.passthrough.run(source.texture, a);
    }
    // 2. Reduce (luminance or min-channel) A → B, 3. blur H B → A, 4. blur V A → B.
    this.reduce.run(a.texture, b);
    this.passes.blur.run(b.texture, a, { u_dir: [this.spacing, 0] });
    this.passes.blur.run(a.texture, b, { u_dir: [0, this.spacing] });

    this.key = key;
    return b.texture;
  }

  private resize(size: Size): void {
    if (this.a && this.a.width === size.width && this.a.height === size.height) return;
    this.disposeTargets();
    const { gl } = this.context;
    const format = this.context.capabilities.renderFormat;
    this.a = createRenderTarget(gl, size.width, size.height, format);
    this.b = createRenderTarget(gl, size.width, size.height, format);
    this.key = ''; // Force a rebuild into the new targets.
  }

  private disposeTargets(): void {
    const { gl } = this.context;
    if (this.a) deleteRenderTarget(gl, this.a);
    if (this.b) deleteRenderTarget(gl, this.b);
    this.a = null;
    this.b = null;
  }

  /** Frees the guide targets. */
  dispose(): void {
    this.disposeTargets();
    this.key = '';
  }
}
