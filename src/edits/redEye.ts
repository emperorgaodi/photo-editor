/**
 * Red-eye correction spots (#75): circular regions where red-channel pixels are
 * desaturated and darkened to remove flash red-eye. Framework-free.
 */

export interface RedEyeSpot {
  id: string;
  /** Centre of the eye, normalised image coordinates (0..1). */
  x: number;
  y: number;
  /** Radius in normalised image units. */
  radius: number;
  /** How aggressively to reduce the red channel (0..1). Defaults to 1. */
  darken: number;
}

export function makeRedEyeSpot(x: number, y: number, radius: number): RedEyeSpot {
  return {
    id: `redeye-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    x,
    y,
    radius,
    darken: 1,
  };
}
