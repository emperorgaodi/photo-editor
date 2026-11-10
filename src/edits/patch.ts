/**
 * A raster patch: the app's first non-parametric edit (M6 content-aware fill).
 * Unlike sliders/curves/retouch spots, a patch is baked pixels — a full-frame
 * PNG overlay whose alpha marks the filled region (cropped to `rect` when present). It is composited onto the
 * source before rendering (see `app/patchCompositor` + `photoLoader.setPatches`),
 * so the original file is never modified and the patch list stays undoable.
 */

/** Where a cropped patch sits in the source frame, in whole source pixels. */
export interface PatchRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One baked fill layer: a PNG overlay (alpha = filled pixels) keyed by id. */
export interface RasterPatch {
  id: string;
  /**
   * Opaque where filled, transparent elsewhere. With `rect` it is just that window of
   * the frame; without, it is a full-frame PNG (how patches were stored before cropping).
   */
  blob: Blob;
  rect?: PatchRect;
}

let nextId = 0;

/** Wraps a PNG blob as a `RasterPatch` with a fresh id; pass `rect` for a cropped blob. */
export function makePatch(blob: Blob, rect?: PatchRect): RasterPatch {
  return { id: `patch-${nextId++}`, blob, ...(rect ? { rect } : {}) };
}
