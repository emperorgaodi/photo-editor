/**
 * Pure face-signal maths for culling (M6). The face detector (`library/faceDetect`)
 * turns a photo into per-face landmarks + a smile score; this module derives the
 * cull signals from them — eye openness (eye-aspect-ratio) and a whole-photo
 * summary — with no dependency on the model, so it is unit-testable.
 */

/** A 2D point (image pixels). */
export interface Point {
  x: number;
  y: number;
}

/** One detected face's raw signals. */
export interface FaceMetric {
  /** Eye-aspect-ratio 0..~0.4; below ~0.18 reads as a closed/blinking eye. */
  eyeOpenness: number;
  /** Smile probability 0..1 (from the expression model). */
  smile: number;
}

/** The per-photo face summary stored on the record and used by auto-cull. */
export interface FaceSummary {
  faceCount: number;
  /** The least-open eye across all faces (catches anyone blinking). */
  minEyeOpenness: number;
  /** The best smile across faces. */
  maxSmile: number;
}

/** Below this eye-aspect-ratio a face is treated as having closed eyes. */
export const CLOSED_EYE_EAR = 0.18;

/** Euclidean distance between two points. */
function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Eye-aspect-ratio for the 6 landmark points of one eye (dlib/face-api order:
 * corners at 0 and 3, upper lids 1–2, lower lids 4–5). Returns 0 for bad input.
 */
export function eyeAspectRatio(eye: readonly Point[]): number {
  if (eye.length < 6) return 0;
  const [p0, p1, p2, p3, p4, p5] = eye as [Point, Point, Point, Point, Point, Point];
  const horizontal = dist(p0, p3);
  if (horizontal === 0) return 0;
  return (dist(p1, p5) + dist(p2, p4)) / (2 * horizontal);
}

/** Summarises detected faces into the per-photo cull signals. */
export function summarizeFaces(faces: readonly FaceMetric[]): FaceSummary {
  if (faces.length === 0) return { faceCount: 0, minEyeOpenness: 1, maxSmile: 0 };
  let minEyeOpenness = Infinity;
  let maxSmile = 0;
  for (const face of faces) {
    minEyeOpenness = Math.min(minEyeOpenness, face.eyeOpenness);
    maxSmile = Math.max(maxSmile, face.smile);
  }
  return { faceCount: faces.length, minEyeOpenness, maxSmile };
}

/** True when a photo has a face whose eyes read as closed. */
export function hasClosedEyes(summary: FaceSummary | undefined): boolean {
  return summary !== undefined && summary.faceCount > 0 && summary.minEyeOpenness < CLOSED_EYE_EAR;
}

/**
 * A "keeper" score for choosing the best of a duplicate group: open eyes and a
 * smile beat a marginally sharper frame. Blur is the base; faces adjust it.
 */
export function keeperScore(
  blurScore: number | undefined,
  summary: FaceSummary | undefined,
): number {
  let score = blurScore ?? 0;
  if (summary && summary.faceCount > 0) {
    if (summary.minEyeOpenness < CLOSED_EYE_EAR) score *= 0.25; // penalise closed eyes hard
    score *= 1 + summary.maxSmile * 0.5; // reward a smile
  }
  return score;
}
