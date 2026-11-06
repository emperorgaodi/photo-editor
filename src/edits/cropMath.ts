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

/**
 * Reshapes a crop to a target pixel aspect ratio (width / height), the largest
 * such rectangle that fits inside the current crop, re-centred on it. Because the
 * crop is in normalised image coordinates, the pixel ratio is divided by the
 * image's own aspect to get the normalised width/height. A `ratio <= 0` means
 * "free" and returns the crop unchanged.
 *
 * @param crop The current crop, normalised 0..1.
 * @param ratio Target width / height in pixels (e.g. 16 / 9), or <= 0 for free.
 * @param imageAspect The source image's width / height in pixels.
 */
export function applyAspectRatio(crop: CropRect, ratio: number, imageAspect: number): CropRect {
  if (ratio <= 0 || imageAspect <= 0) return crop;
  const targetWH = ratio / imageAspect; // normalised width / height

  // Start from the current width; if that overflows the frame, drive off height.
  let width = crop.width;
  let height = width / targetWH;
  if (height > 1) {
    height = 1;
    width = height * targetWH;
  }
  if (width > 1) {
    width = 1;
    height = width / targetWH;
  }

  const centerX = crop.x + crop.width / 2;
  const centerY = crop.y + crop.height / 2;
  return clampCrop({ x: centerX - width / 2, y: centerY - height / 2, width, height });
}

/** Translates the whole rectangle by a normalised delta, keeping it inside 0..1. */
export function moveCrop(crop: CropRect, dx: number, dy: number): CropRect {
  return {
    ...crop,
    x: clamp(crop.x + dx, 0, 1 - crop.width),
    y: clamp(crop.y + dy, 0, 1 - crop.height),
  };
}

/**
 * Like `dragCorner`, but keeps normalised width / height at `targetWH`, growing
 * from the fixed opposite corner and shrinking to stay inside 0..1.
 */
export function dragCornerLocked(
  crop: CropRect,
  corner: CropCorner,
  dx: number,
  dy: number,
  targetWH: number,
): CropRect {
  const free = dragCorner(crop, corner, dx, dy);
  const isWest = corner === 'nw' || corner === 'sw';
  const isNorth = corner === 'nw' || corner === 'ne';
  const anchorX = isWest ? crop.x + crop.width : crop.x;
  const anchorY = isNorth ? crop.y + crop.height : crop.y;
  const maxWidth = isWest ? anchorX : 1 - anchorX;
  const maxHeight = isNorth ? anchorY : 1 - anchorY;
  let width = Math.min(Math.max(free.width, free.height * targetWH), maxWidth);
  let height = width / targetWH;
  if (height > maxHeight) {
    height = maxHeight;
    width = height * targetWH;
  }
  return {
    x: isWest ? anchorX - width : anchorX,
    y: isNorth ? anchorY - height : anchorY,
    width,
    height,
  };
}
