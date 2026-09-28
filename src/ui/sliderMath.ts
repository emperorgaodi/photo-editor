/**
 * Pure value math for the Slider component.
 *
 * Kept free of DOM and React so the interaction rules (stepping, snapping,
 * fine-drag sensitivity, keyboard semantics) can be unit tested directly.
 */

/** Inclusive numeric range with a quantisation step. */
export interface SliderRange {
  min: number;
  max: number;
  step: number;
}

/** Fine-drag (Shift held) moves 1/10th as far per pixel as a normal drag. */
export const FINE_DRAG_FACTOR = 0.1;

/** Shift+arrow and PageUp/PageDown move 10 steps at a time. */
export const COARSE_STEP_MULTIPLIER = 10;

/** Clamps `value` into the inclusive range [`min`, `max`]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Number of decimal places implied by a step, used to keep snapped values free
 * of floating-point dust (e.g. 0.30000000000000004).
 */
export function decimalPlaces(step: number): number {
  const text = String(step);
  const exponent = text.indexOf('e-');
  if (exponent !== -1) return Number(text.slice(exponent + 2));
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * Snaps `value` to the nearest step boundary anchored at `range.min`, then
 * clamps it into range. A non-positive step disables snapping.
 */
export function snapToStep(value: number, range: SliderRange): number {
  const { min, max, step } = range;
  if (!Number.isFinite(value)) return min;
  if (step <= 0) return clamp(value, min, max);
  const snapped = min + Math.round((value - min) / step) * step;
  return clamp(Number(snapped.toFixed(decimalPlaces(step))), min, max);
}

/**
 * Next value for a keyboard interaction, or `null` when the key is not one the
 * slider handles (so the caller can leave the event alone).
 *
 * Arrows move one step, or ten with Shift. Home/End jump to the range ends.
 */
export function keyboardValue(
  key: string,
  isShiftHeld: boolean,
  value: number,
  range: SliderRange,
): number | null {
  const stride = range.step * (isShiftHeld ? COARSE_STEP_MULTIPLIER : 1);

  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return snapToStep(value + stride, range);
    case 'ArrowLeft':
    case 'ArrowDown':
      return snapToStep(value - stride, range);
    case 'PageUp':
      return snapToStep(value + range.step * COARSE_STEP_MULTIPLIER, range);
    case 'PageDown':
      return snapToStep(value - range.step * COARSE_STEP_MULTIPLIER, range);
    case 'Home':
      return range.min;
    case 'End':
      return range.max;
    default:
      return null;
  }
}

/**
 * Value after dragging `deltaPx` horizontally from `startValue`.
 *
 * A full-width drag covers the full range; holding Shift (`isFine`) reduces
 * sensitivity by {@link FINE_DRAG_FACTOR} for precise adjustment.
 * Returns `startValue` snapped when the track has no measurable width.
 */
export function dragValue(
  startValue: number,
  deltaPx: number,
  trackWidthPx: number,
  range: SliderRange,
  isFine: boolean,
): number {
  if (trackWidthPx <= 0) return snapToStep(startValue, range);
  const valuePerPixel = (range.max - range.min) / trackWidthPx;
  const sensitivity = isFine ? FINE_DRAG_FACTOR : 1;
  return snapToStep(startValue + deltaPx * valuePerPixel * sensitivity, range);
}

/** Position of `value` within the range, as a 0..1 fraction. */
export function valueToFraction(value: number, range: SliderRange): number {
  const span = range.max - range.min;
  if (span <= 0) return 0;
  return clamp((value - range.min) / span, 0, 1);
}

/**
 * Parses text typed into the numeric readout.
 * Returns `null` for anything that is not a finite number, so the caller can
 * reject the edit and restore the previous value rather than store NaN.
 */
export function parseTypedValue(text: string, range: SliderRange): number | null {
  const trimmed = text.trim().replace(/^\+/, '');
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return snapToStep(parsed, range);
}
