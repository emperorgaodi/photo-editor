/**
 * Image geometry: crop, 90° rotation and flips. Pure and framework-free
 * (ARCHITECTURE §1). Applied as a UV remap when sampling the source, not a pixel
 * pass (ARCHITECTURE §2, pass 0).
 *
 * The crop is stored in normalised 0..1 coordinates of the **unrotated** source,
 * so it survives changes of preview resolution. Straighten (`angle`) lands with
 * the crop overlay; it is not modelled here yet.
 */
import type { Size } from '@/engine/view';

/** A crop rectangle in normalised 0..1 coordinates of the unrotated source. */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Clockwise quarter turns. */
export type Rotate90 = 0 | 1 | 2 | 3;

export interface Geometry {
  crop: CropRect;
  rotate90: Rotate90;
  flipH: boolean;
  flipV: boolean;
}

/** The whole frame. */
export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

/** No crop, no rotation, no flip. */
export const IDENTITY_GEOMETRY: Geometry = {
  crop: FULL_CROP,
  rotate90: 0,
  flipH: false,
  flipV: false,
};

/** Whether `geometry` leaves the image untouched, so the geometry pass can be skipped. */
export function isIdentityGeometry(geometry: Geometry): boolean {
  const { crop, rotate90, flipH, flipV } = geometry;
  return (
    rotate90 === 0 &&
    !flipH &&
    !flipV &&
    crop.x === 0 &&
    crop.y === 0 &&
    crop.width === 1 &&
    crop.height === 1
  );
}

/** Size of the visible result in source pixels: cropped, then swapped if rotated odd. */
export function outputSize(source: Size, geometry: Geometry): Size {
  const cropped = {
    width: Math.max(1, Math.round(source.width * geometry.crop.width)),
    height: Math.max(1, Math.round(source.height * geometry.crop.height)),
  };
  return geometry.rotate90 % 2 === 0 ? cropped : { width: cropped.height, height: cropped.width };
}

/**
 * Maps a point in the visible-result UV space (0..1 over the cropped, rotated,
 * flipped image) back to the source texture UV to sample. The geometry shader
 * and any hit-testing must agree with this function.
 */
export function sampleSourceUv(
  geometry: Geometry,
  output: { x: number; y: number },
): { x: number; y: number } {
  // Undo the clockwise rotation: output → crop-local coordinates.
  const c = unrotate(output, geometry.rotate90);
  if (geometry.flipH) c.x = 1 - c.x;
  if (geometry.flipV) c.y = 1 - c.y;
  // Crop-local (0..1) → source UV.
  return {
    x: geometry.crop.x + c.x * geometry.crop.width,
    y: geometry.crop.y + c.y * geometry.crop.height,
  };
}

/** Inverse of a clockwise quarter-turn in the unit square (y-down, top-left origin). */
function unrotate(p: { x: number; y: number }, rotate90: Rotate90): { x: number; y: number } {
  switch (rotate90) {
    case 1:
      return { x: p.y, y: 1 - p.x };
    case 2:
      return { x: 1 - p.x, y: 1 - p.y };
    case 3:
      return { x: 1 - p.y, y: p.x };
    default:
      return { x: p.x, y: p.y };
  }
}

/** Adds `turns` clockwise quarter-turns, wrapping to 0..3. */
export function addRotation(rotate90: Rotate90, turns: number): Rotate90 {
  return ((((rotate90 + turns) % 4) + 4) % 4) as Rotate90;
}
