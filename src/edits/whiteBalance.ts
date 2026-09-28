/**
 * White-balance maths, shared by the shader (as a reference), the eyedropper and
 * the presets. Pure and framework-free (ARCHITECTURE §1).
 *
 * Model: green is the anchor (multiplier 1). Temperature warms by raising the red
 * multiplier and lowering blue; tint moves red+blue together against green
 * (magenta ↔ green). Both inputs are normalised −100..100, 0 = as-shot. This is a
 * deliberate approximation of a Kelvin model; the shader header repeats the
 * formula so the two never drift.
 */
import type { EditParams } from '@/edits/types';

/** How strongly temperature and tint move the channel multipliers at ±100. */
const TEMP_STRENGTH = 0.4;
const TINT_STRENGTH = 0.4;
/** Guards divisions when a sampled pixel has a near-zero channel. */
const MIN_CHANNEL = 1e-4;

/** RGB channel multipliers for a temperature/tint pair. Green stays at 1. */
export function whiteBalanceMultipliers(
  temperature: number,
  tint: number,
): [number, number, number] {
  const t = temperature / 100;
  const m = tint / 100;
  const tintGain = 1 + TINT_STRENGTH * m;
  return [(1 + TEMP_STRENGTH * t) * tintGain, 1, (1 - TEMP_STRENGTH * t) * tintGain];
}

/**
 * Temperature/tint that neutralise a measured linear colour — the eyedropper.
 * Solves for the multipliers that would make `rgb` grey (r = g = b), then inverts
 * the multiplier model. Result is clamped to the −100..100 range.
 *
 * @param rgb Linear RGB sampled from the source (each channel > 0 ideally).
 */
export function neutralizingWhiteBalance(rgb: readonly [number, number, number]): {
  temperature: number;
  tint: number;
} {
  const r = Math.max(rgb[0], MIN_CHANNEL);
  const g = Math.max(rgb[1], MIN_CHANNEL);
  const b = Math.max(rgb[2], MIN_CHANNEL);

  // We need mulR·r = g and mulB·b = g (green is the anchor), so:
  const ratio = b / r; // = (1 + kt)/(1 - kt) from the two temperature terms
  const kt = TEMP_STRENGTH; // local alias for readability
  const t = (ratio - 1) / (kt * (1 + ratio));
  const tempGain = 1 + kt * t;
  const tintGain = g / r / tempGain; // (1 + TINT_STRENGTH·m)
  const m = (tintGain - 1) / TINT_STRENGTH;

  return {
    temperature: clampUnit(t) * 100,
    tint: clampUnit(m) * 100,
  };
}

function clampUnit(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** Fixed white-balance presets as normalised temperature/tint offsets from as-shot. */
export const WHITE_BALANCE_PRESETS: Readonly<
  Record<string, Pick<EditParams, 'temperature' | 'tint'>>
> = {
  'As Shot': { temperature: 0, tint: 0 },
  Daylight: { temperature: 12, tint: 4 },
  Cloudy: { temperature: 28, tint: 8 },
  Shade: { temperature: 42, tint: 12 },
  Tungsten: { temperature: -55, tint: 6 },
  Fluorescent: { temperature: -35, tint: 22 },
};

/** Preset names in menu order. */
export const WHITE_BALANCE_PRESET_NAMES = Object.keys(WHITE_BALANCE_PRESETS);
