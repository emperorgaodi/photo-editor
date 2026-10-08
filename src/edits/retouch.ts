/**
 * Retouch spots (M5): non-destructive spot heal / clone, for sensor dust and
 * small distractions. Framework-free (ARCHITECTURE §1); the GPU pass mirrors this
 * geometry. Coordinates are normalised 0..1 in *image* space, like masks, so a
 * spot survives zoom and pan. Retouch is applied to the linear source *before*
 * every other pass, so later adjustments stack on top of the clean pixels.
 */

/** A circular destination patch (centre + radius, normalised image units). */
export interface RetouchDisc {
  x: number;
  y: number;
  /** Radius in normalised image units. */
  r: number;
}

/** A source sample point (centre of the patch copied into the destination). */
export interface RetouchPoint {
  x: number;
  y: number;
}

/**
 * One retouch spot: copy the source patch into the destination disc. `clone`
 * copies pixels verbatim; `heal` also shifts them by the difference in mean
 * colour between the two edges, so the patch blends into its surroundings (a
 * cheap Poisson approximation). `feather` (0..1) softens the disc edge; `opacity`
 * (0..1) scales the whole effect.
 */
export interface RetouchSpot {
  id: string;
  kind: 'heal' | 'clone';
  dst: RetouchDisc;
  src: RetouchPoint;
  feather: number;
  opacity: number;
}

/** A fresh retouch spot from a destination disc and a source point. */
export function makeRetouchSpot(
  kind: 'heal' | 'clone',
  dst: RetouchDisc,
  src: RetouchPoint,
  feather = 0.5,
): RetouchSpot {
  return {
    id: `retouch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    dst,
    src,
    feather,
    opacity: 1,
  };
}

/**
 * A default source point offset from a destination disc: a bit to the right
 * (clamped into frame), a sensible auto-pick before the user drags the source
 * handle. ponytail: fixed offset, not the issue's "search for the
 * lowest-difference patch" — that neighbourhood search is the upgrade.
 */
export function defaultSourceFor(dst: RetouchDisc): RetouchPoint {
  const offset = dst.r * 2.5;
  const x = dst.x + offset < 1 ? dst.x + offset : dst.x - offset;
  return { x: Math.min(1, Math.max(0, x)), y: dst.y };
}
