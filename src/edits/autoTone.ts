/**
 * Histogram-based auto tone and auto white balance (#50).
 *
 * All computation is on the CPU from a small (≤256px) sRGB sample —
 * fast enough for a one-shot button press.
 */
import { EDIT_RANGES } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

/** sRGB gamma to linear (approximate fast path). */
function toLinear(v: number): number {
  const n = v / 255;
  return n <= 0.04045 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
}

/** Rec.709 luminance of a linear RGB triple. */
function luma(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Returns suggested exposure correction (EV stops) to bring the image to
 * a target mean luminance of ~0.18 while clipping the brightest/darkest 0.1%.
 *
 * @param pixels  RGBA8 sRGB pixels from readHistogramSample (no edits applied).
 */
export function suggestExposure(pixels: ImageData): number {
  const { data, width, height } = pixels;
  const n = width * height;

  // Collect per-pixel luminance into a sorted array.
  const lums: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const off = i * 4;
    lums[i] = luma(toLinear(data[off]!), toLinear(data[off + 1]!), toLinear(data[off + 2]!));
  }
  lums.sort((a, b) => a - b);

  // Clip 0.1% on each end to ignore blown/crushed extreme pixels.
  const clip = Math.max(1, Math.round(n * 0.001));
  const clipped = lums.slice(clip, n - clip);
  if (clipped.length === 0) return 0;

  const mean = clipped.reduce((s, v) => s + v, 0) / clipped.length;
  if (mean <= 0) return 0;

  // Exposure in EV stops: how many stops to shift mean to 0.18.
  const ev = Math.log2(0.18 / mean);

  // Clamp to the slider range.
  const range = EDIT_RANGES.exposure;
  return Math.max(range.min, Math.min(range.max, Math.round(ev * 10) / 10));
}

/**
 * Returns suggested temperature and tint to make the scene look grey
 * (grey-world assumption: neutral scene has equal R/G/B channel means).
 *
 * The sliders use an empirical linear mapping derived from how the
 * wb_exposure_contrast shader applies them:
 *   R_mul = (1 + TEMP_STRENGTH * t) * (1 + TINT_STRENGTH * m)
 *   G_mul = 1
 *   B_mul = (1 - TEMP_STRENGTH * t) * (1 + TINT_STRENGTH * m)
 * where TEMP_STRENGTH = TINT_STRENGTH = 0.4 and t,m are slider/100.
 */
export function suggestWhiteBalance(pixels: ImageData): { temperature: number; tint: number } {
  const { data, width, height } = pixels;
  const n = width * height;

  let sumR = 0,
    sumG = 0,
    sumB = 0;
  for (let i = 0; i < n; i++) {
    const off = i * 4;
    sumR += toLinear(data[off]!);
    sumG += toLinear(data[off + 1]!);
    sumB += toLinear(data[off + 2]!);
  }
  const meanR = sumR / n;
  const meanG = sumG / n;
  const meanB = sumB / n;

  if (meanG === 0) return { temperature: 0, tint: 0 };

  const TEMP_STRENGTH = 0.4;
  const TINT_STRENGTH = 0.4;

  // Invert the WB shader: to neutralise, target R_mul = G_mul = B_mul.
  // Warm (positive t) raises R, lowers B. To reduce excess R, go cooler (negative t).
  const rRatio = meanR / meanG;
  const bRatio = meanB / meanG;

  // t makes R_mul / B_mul balance: use R channel (dominant warm/cool cue).
  const tRaw = ((1 / rRatio - 1) / TEMP_STRENGTH) * 100;

  // m drives overall green vs RB. Mean of R and B vs G.
  const meanRB = (meanR + meanB) / 2;
  const gRatio = meanRB > 0 ? meanG / meanRB : 1;
  const mRaw = ((1 / gRatio - 1) / TINT_STRENGTH) * 100;

  // Suppress unused variable warning.
  void bRatio;

  const tRange = EDIT_RANGES.temperature;
  const mRange = EDIT_RANGES.tint;

  // ponytail: linear inversion; good for most scenes, may drift for strong colour casts.
  return {
    temperature: Math.max(tRange.min, Math.min(tRange.max, Math.round(tRaw))),
    tint: Math.max(mRange.min, Math.min(mRange.max, Math.round(mRaw))),
  };
}

/**
 * Computes both exposure and WB corrections from the raw (unedited) sample.
 * Returns a partial EditParams suitable for `editStore.setParams`.
 */
export function autoToneAndWB(pixels: ImageData): Partial<EditParams> {
  const exposure = suggestExposure(pixels);
  const { temperature, tint } = suggestWhiteBalance(pixels);
  return { exposure, temperature, tint };
}
