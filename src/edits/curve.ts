/**
 * Tone-curve maths (M4): turn a handful of control points into a 256-entry
 * lookup table the GPU can sample. Pure and framework-free (ARCHITECTURE §1).
 *
 * Interpolation is monotone cubic (Fritsch–Carlson): a smooth curve through the
 * points that never overshoots, so a tone curve can't invert or ring between
 * control points — dragging one point up never dips the curve below its
 * neighbours. Points and values live in the normalised 0..1 range; the LUT is
 * later uploaded as an R16F texture and sampled per channel.
 */

/** A control point on the curve; both axes normalised 0..1. */
export interface CurvePoint {
  /** Input level, 0..1. */
  x: number;
  /** Output level, 0..1. */
  y: number;
}

/** The straight line y = x: the curve that changes nothing. */
export const IDENTITY_CURVE: readonly CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

/** A fresh identity curve (a new mutable array, safe to store per photo). */
export function defaultCurve(): CurvePoint[] {
  return [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ];
}

/** Whether `points` is the identity curve, so the curve pass can be skipped. */
export function isIdentityCurve(points: readonly CurvePoint[]): boolean {
  return (
    points.length === 2 &&
    points[0]!.x === 0 &&
    points[0]!.y === 0 &&
    points[1]!.x === 1 &&
    points[1]!.y === 1
  );
}

/** Default LUT length: one entry per 8-bit input level. */
export const CURVE_LUT_SIZE = 256;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Sorts by x and drops points that repeat an x already seen, so the interpolation
 * always has strictly increasing knots (a vertical segment has no single value).
 */
function normalizePoints(points: readonly CurvePoint[]): CurvePoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const unique: CurvePoint[] = [];
  for (const point of sorted) {
    if (unique.length === 0 || point.x > unique[unique.length - 1]!.x) {
      unique.push({ x: clamp01(point.x), y: clamp01(point.y) });
    }
  }
  return unique;
}

/**
 * Monotone (Fritsch–Carlson) tangents for the sorted knots: start from centred
 * secants, then limit them so no segment overshoots its endpoints.
 */
function monotoneTangents(knots: readonly CurvePoint[]): number[] {
  const n = knots.length;
  const secants: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = knots[i + 1]!.x - knots[i]!.x;
    secants.push((knots[i + 1]!.y - knots[i]!.y) / dx);
  }

  const tangents: number[] = new Array(n);
  tangents[0] = secants[0] ?? 0;
  tangents[n - 1] = secants[n - 2] ?? 0;
  for (let i = 1; i < n - 1; i++) tangents[i] = (secants[i - 1]! + secants[i]!) / 2;

  for (let i = 0; i < n - 1; i++) {
    const secant = secants[i]!;
    if (secant === 0) {
      // A flat segment must stay flat, or the cubic would bulge past the endpoints.
      tangents[i] = 0;
      tangents[i + 1] = 0;
      continue;
    }
    const alpha = tangents[i]! / secant;
    const beta = tangents[i + 1]! / secant;
    const magnitude = alpha * alpha + beta * beta;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[i] = scale * alpha * secant;
      tangents[i + 1] = scale * beta * secant;
    }
  }
  return tangents;
}

/** Cubic-Hermite value at `x` (already clamped) over strictly increasing `knots`. */
function hermiteAt(knots: readonly CurvePoint[], tangents: readonly number[], x: number): number {
  if (x <= knots[0]!.x) return knots[0]!.y;
  if (x >= knots[knots.length - 1]!.x) return knots[knots.length - 1]!.y;

  let i = 0;
  while (i < knots.length - 1 && x > knots[i + 1]!.x) i++;
  const start = knots[i]!;
  const end = knots[i + 1]!;
  const h = end.x - start.x;
  const t = (x - start.x) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const y = h00 * start.y + h10 * h * tangents[i]! + h01 * end.y + h11 * h * tangents[i + 1]!;
  return clamp01(y);
}

/** Evaluates the monotone-cubic curve at input `x` (0..1), clamped to the endpoints. */
export function evaluateCurve(points: readonly CurvePoint[], x: number): number {
  const knots = normalizePoints(points);
  if (knots.length === 0) return clamp01(x);
  if (knots.length === 1) return knots[0]!.y;
  return hermiteAt(knots, monotoneTangents(knots), clamp01(x));
}

/**
 * Samples the curve into a `size`-entry LUT, entry `k` holding the output for
 * input `k / (size - 1)`.
 */
export function curveToLut(points: readonly CurvePoint[], size = CURVE_LUT_SIZE): Float32Array {
  const lut = new Float32Array(size);
  const knots = normalizePoints(points);

  if (knots.length === 0) {
    for (let k = 0; k < size; k++) lut[k] = k / (size - 1);
    return lut;
  }
  if (knots.length === 1) {
    lut.fill(knots[0]!.y);
    return lut;
  }

  const tangents = monotoneTangents(knots);
  for (let k = 0; k < size; k++) lut[k] = hermiteAt(knots, tangents, k / (size - 1));
  return lut;
}
