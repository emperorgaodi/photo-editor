/**
 * Pure maths for the interactive crop rectangle, in normalised 0..1 coordinates.
 * The overlay turns pointer drags into these calls; keeping the maths here makes
 * it testable without the DOM.
 */
import type { CropRect } from '@/edits/geometry';

/** Smallest crop side, so a rectangle can never collapse to nothing. */
export const MIN_CROP_SIZE = 0.05;

/** A draggable corner of the crop rectangle. */
export type CropCorner = 'nw' | 'ne' | 'sw' | 'se';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Clamps a rectangle inside 0..1 and enforces the minimum size. */
export function clampCrop(crop: CropRect): CropRect {
  const width = clamp(crop.width, MIN_CROP_SIZE, 1);
  const height = clamp(crop.height, MIN_CROP_SIZE, 1);
  return {
    width,
    height,
    x: clamp(crop.x, 0, 1 - width),
    y: clamp(crop.y, 0, 1 - height),
  };
}

/**
 * Moves one corner by a normalised delta, keeping the opposite corner fixed and
 * respecting the minimum size and the 0..1 bounds.
 */
export function dragCorner(crop: CropRect, corner: CropCorner, dx: number, dy: number): CropRect {
  let left = crop.x;
  let top = crop.y;
  let right = crop.x + crop.width;
  let bottom = crop.y + crop.height;

  if (corner === 'nw' || corner === 'sw') left = clamp(left + dx, 0, right - MIN_CROP_SIZE);
  else right = clamp(right + dx, left + MIN_CROP_SIZE, 1);
  if (corner === 'nw' || corner === 'ne') top = clamp(top + dy, 0, bottom - MIN_CROP_SIZE);
  else bottom = clamp(bottom + dy, top + MIN_CROP_SIZE, 1);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Translates the whole rectangle by a normalised delta, keeping it inside 0..1. */
export function moveCrop(crop: CropRect, dx: number, dy: number): CropRect {
  return {
    ...crop,
    x: clamp(crop.x + dx, 0, 1 - crop.width),
    y: clamp(crop.y + dy, 0, 1 - crop.height),
  };
}
