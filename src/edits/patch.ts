/**
 * A raster patch: the app's first non-parametric edit (M6 content-aware fill).
 * Unlike sliders/curves/retouch spots, a patch is baked pixels — a full-frame
 * PNG overlay whose alpha marks the filled region. It is composited onto the
 * source before rendering (see `app/patchCompositor` + `photoLoader.setPatches`),
 * so the original file is never modified and the patch list stays undoable.
 */

/** One baked fill layer: a PNG overlay (alpha = filled pixels) keyed by id. */
export interface RasterPatch {
  id: string;
  /** Full-frame PNG; opaque where filled, transparent elsewhere. */
  blob: Blob;
}

let nextId = 0;

/** Wraps a PNG blob as a `RasterPatch` with a fresh id. */
export function makePatch(blob: Blob): RasterPatch {
  return { id: `patch-${nextId++}`, blob };
}
