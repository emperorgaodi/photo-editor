/**
 * GPU side of the per-photo analysis maps (subject / sky / depth masks).
 *
 * A map is computed once on the *uncropped* source. Masks are rendered in output
 * space, so before a mask samples a map it is pushed through the same geometry
 * pass (crop / rotate / flip) as the photo. That aligned copy is cached per
 * (map, geometry, size), so dragging sliders re-uses it and only a crop or
 * rotate change recomputes it. The aligned copy is capped at a modest size: the
 * maps themselves are low resolution, so more pixels would add nothing.
 *
 * Maps belong to the photo, not to one image upload, so they are cleared
 * explicitly (`clear`) rather than whenever the image is re-uploaded.
 */
import type { AnalysisKind, AnalysisMap } from '@/edits/analysis';
import type { GlContext } from '@/engine/glContext';
import type { PassStep } from '@/engine/pipeline';
import { createRenderTarget, deleteRenderTarget, type RenderTarget } from '@/engine/renderTarget';
import { createTexture } from '@/engine/texture';
import type { Size } from '@/engine/view';

/** Longest edge of the geometry-aligned copy of a map. */
const ALIGNED_MAX_EDGE = 1024;

interface Entry {
  texture: WebGLTexture;
  aligned: { key: string; target: RenderTarget } | null;
}

/** Largest size with `size`'s aspect ratio whose longest edge is at most `maxEdge`. */
function fitWithin(size: Size, maxEdge: number): Size {
  const scale = Math.min(1, maxEdge / Math.max(size.width, size.height));
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
}

export class AnalysisMaps {
  private readonly entries = new Map<AnalysisKind, Entry>();
  private zero: WebGLTexture | null = null;

  constructor(private readonly context: GlContext) {}

  /**
   * Uploads `map` for `kind` (replacing any previous one), or removes it with `null`.
   * @throws {Error} If `map.data` is not `width * height` values.
   */
  set(kind: AnalysisKind, map: AnalysisMap | null): void {
    if (map && map.data.length !== map.width * map.height) {
      throw new Error(
        `The ${kind} map is ${map.width}×${map.height} but has ${map.data.length} values.`,
      );
    }
    this.remove(kind);
    if (!map) return;
    // RGBA8 with the value in every channel: filterable everywhere, no float extension.
    const rgba = new Uint8Array(map.data.length * 4);
    for (let i = 0; i < map.data.length; i++) {
      const value = map.data[i]!;
      const o = i * 4;
      rgba[o] = value;
      rgba[o + 1] = value;
      rgba[o + 2] = value;
      rgba[o + 3] = 255;
    }
    const texture = createTexture(this.context.gl, {
      width: map.width,
      height: map.height,
      format: 'rgba8',
      data: rgba,
      filter: 'linear',
    });
    this.entries.set(kind, { texture, aligned: null });
  }

  /**
   * The texture a mask should sample for `kind`, lined up with the output: the map
   * run through `geometry.step` (cached), the raw map when the geometry is the
   * identity, or an all-zero texture when no map is loaded (covers nothing).
   *
   * @param geometry The geometry pass step (null = identity) and a key that changes
   *   whenever the geometry does.
   * @param output Size of the image being rendered, for the aligned copy's aspect.
   */
  textureFor(
    kind: AnalysisKind,
    geometry: { step: PassStep | null; key: string },
    output: Size,
  ): WebGLTexture {
    const entry = this.entries.get(kind);
    if (!entry) return this.zeroTexture();
    if (!geometry.step) {
      this.freeAligned(entry);
      return entry.texture;
    }
    const size = fitWithin(output, ALIGNED_MAX_EDGE);
    const key = `${geometry.key}|${size.width}x${size.height}`;
    if (entry.aligned?.key !== key) {
      this.freeAligned(entry);
      const { gl, capabilities } = this.context;
      const target = createRenderTarget(gl, size.width, size.height, capabilities.renderFormat);
      const { pass, uniforms, extraTextures } = geometry.step;
      pass.run(entry.texture, target, uniforms, extraTextures);
      entry.aligned = { key, target };
    }
    return entry.aligned.target.texture;
  }

  /** Whether a map is loaded for `kind`. */
  has(kind: AnalysisKind): boolean {
    return this.entries.has(kind);
  }

  /** Frees every map (use when switching to a different photo). */
  clear(): void {
    for (const kind of [...this.entries.keys()]) this.remove(kind);
  }

  /** Frees everything, including the empty texture. */
  dispose(): void {
    this.clear();
    if (this.zero) this.context.gl.deleteTexture(this.zero);
    this.zero = null;
  }

  private remove(kind: AnalysisKind): void {
    const entry = this.entries.get(kind);
    if (!entry) return;
    this.freeAligned(entry);
    this.context.gl.deleteTexture(entry.texture);
    this.entries.delete(kind);
  }

  private freeAligned(entry: Entry): void {
    if (!entry.aligned) return;
    deleteRenderTarget(this.context.gl, entry.aligned.target);
    entry.aligned = null;
  }

  private zeroTexture(): WebGLTexture {
    this.zero ??= createTexture(this.context.gl, {
      width: 1,
      height: 1,
      format: 'rgba8',
      data: new Uint8Array(4),
      filter: 'nearest',
    });
    return this.zero;
  }
}
