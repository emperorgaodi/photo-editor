/**
 * Per-photo analysis maps: image-sized 8-bit maps computed once by a model or
 * heuristic and referenced by image-driven masks (subject, sky, depth). Defined
 * here, framework-free, so both the library (storage) and the engine (rendering)
 * can use them without depending on each other.
 */

/** What an analysis map describes. */
export type AnalysisKind = 'subject' | 'sky' | 'depth';

/** Every kind, for loops that must cover them all. */
export const ANALYSIS_KINDS: readonly AnalysisKind[] = ['subject', 'sky', 'depth'];

/**
 * An image-sized map in *source* space (before crop/rotate). Subject and sky hold
 * coverage (255 = fully selected); depth holds normalised depth (0 = nearest,
 * 255 = farthest).
 */
export interface AnalysisMap {
  width: number;
  height: number;
  /** 0..255, row-major, top-left first. Length must be `width * height`. */
  data: Uint8Array;
  /** What produced it, e.g. 'u2netp', 'heuristic', 'depth-anything-v2-small'. */
  modelId: string;
}
