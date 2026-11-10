/**
 * Bilinear resampling of image planes for model input and output. Pure functions so
 * they can be tested without a canvas or a model.
 */

/** Resizes one `sw`×`sh` plane to `dw`×`dh` with bilinear interpolation (pixel centres aligned). */
export function resizePlane(
  src: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
): Float32Array {
  const out = new Float32Array(dw * dh);
  const sx = sw / dw;
  const sy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const top = src[y0 * sw + x0]! * (1 - tx) + src[y0 * sw + x1]! * tx;
      const bottom = src[y1 * sw + x0]! * (1 - tx) + src[y1 * sw + x1]! * tx;
      out[y * dw + x] = top * (1 - ty) + bottom * ty;
    }
  }
  return out;
}

/**
 * RGBA bytes → CHW float32 for a model: each channel is resized to `dw`×`dh`, scaled to
 * 0..1 and normalised with `(v - mean) / std` per channel.
 */
export function rgbaToNormalizedChw(
  rgba: ArrayLike<number>,
  sw: number,
  sh: number,
  dw: number,
  dh: number,
  mean: readonly [number, number, number],
  std: readonly [number, number, number],
): Float32Array {
  const out = new Float32Array(3 * dw * dh);
  const plane = new Float32Array(sw * sh);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < sw * sh; i++) plane[i] = rgba[i * 4 + c]! / 255;
    const resized = resizePlane(plane, sw, sh, dw, dh);
    for (let i = 0; i < dw * dh; i++) out[c * dw * dh + i] = (resized[i]! - mean[c]!) / std[c]!;
  }
  return out;
}

/** Rescales values linearly so the smallest becomes 0 and the largest 1 (all zeros if flat). */
export function minMaxNormalize(values: Float32Array): Float32Array {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const out = new Float32Array(values.length);
  const range = max - min;
  if (!(range > 0)) return out;
  for (let i = 0; i < values.length; i++) out[i] = (values[i]! - min) / range;
  return out;
}

/** ImageNet statistics used by both the subject and depth models. */
export const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
export const IMAGENET_STD = [0.229, 0.224, 0.225] as const;
