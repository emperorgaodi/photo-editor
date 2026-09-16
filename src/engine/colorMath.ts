/**
 * The sRGB transfer function (IEC 61966-2-1) on the CPU.
 *
 * These must match `shaders/srgb_to_linear.frag` and `shaders/linear_to_srgb.frag`.
 * They serve as the reference in GPU tests and are used wherever a single
 * colour is converted outside a shader (eyedropper, histogram — M2+).
 *
 * Deliberately the piecewise curve, not `pow(x, 2.2)`: the approximation is off
 * by several levels in the shadows, which is exactly where editing is sensitive.
 */

const DECODE_THRESHOLD = 0.04045;
const ENCODE_THRESHOLD = 0.0031308;
const LINEAR_SEGMENT_SLOPE = 12.92;
const CURVE_SCALE = 1.055;
const CURVE_OFFSET = 0.055;
const CURVE_EXPONENT = 2.4;

/**
 * Converts an sRGB-encoded channel to linear light.
 * @param encoded Channel value; clamped to 0..1 first, as stored images cannot exceed it.
 */
export function srgbToLinear(encoded: number): number {
  const c = Math.min(1, Math.max(0, encoded));
  return c <= DECODE_THRESHOLD
    ? c / LINEAR_SEGMENT_SLOPE
    : ((c + CURVE_OFFSET) / CURVE_SCALE) ** CURVE_EXPONENT;
}

/**
 * Converts a linear-light channel to sRGB encoding.
 * @param linear Channel value. Negatives clamp to 0; values above 1 (highlight
 *   headroom) are encoded rather than clipped, so clipping happens only at output.
 */
export function linearToSrgb(linear: number): number {
  const c = Math.max(0, linear);
  return c <= ENCODE_THRESHOLD
    ? c * LINEAR_SEGMENT_SLOPE
    : CURVE_SCALE * c ** (1 / CURVE_EXPONENT) - CURVE_OFFSET;
}
