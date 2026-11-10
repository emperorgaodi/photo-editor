/**
 * Local-adjustment masks (M5): the geometry that decides *where* a set of edits
 * applies, plus the pure coverage maths. Framework-free (ARCHITECTURE §1); the GPU
 * mask shaders mirror these functions, like `colorMath` mirrors the colour passes.
 *
 * All coordinates are normalised 0..1 in *image* space (not screen space), so a
 * mask survives zoom, pan and crop. Coverage is 0..1: 1 = the edit fully applies,
 * 0 = untouched. `LocalAdjustment.invert` flips the coverage; masks themselves
 * carry no invert flag, so there is one obvious place to toggle inside/outside.
 */
import type { EditParams } from '@/edits/types';

/** A point in normalised image coordinates (0..1). */
export interface Point {
  x: number;
  y: number;
}

/**
 * A linear (graduated) mask: full coverage on the `p0` side, ramping to zero at
 * the `p1` side. The band between the two points is the feather; points before
 * `p0` are fully covered, points past `p1` are uncovered.
 */
export interface LinearMask {
  kind: 'linear';
  p0: Point;
  p1: Point;
}

/**
 * A radial (elliptical) mask: full coverage inside, feathering to zero at the
 * ellipse edge. `feather` (0..1) is the fraction of the radius over which it ramps.
 */
export interface RadialMask {
  kind: 'radial';
  center: Point;
  radiusX: number;
  radiusY: number;
  /** Rotation of the ellipse in radians. */
  rotation: number;
  feather: number;
}

/**
 * A luminance-range mask: covers pixels whose luminance falls in `[lo, hi]`,
 * feathering outside the band. Unlike the geometric masks its coverage depends on
 * the image, not position, so it has no on-canvas handles. `range`/`feather` are
 * 0..1. Computed from the source luminance (see the identity-geometry caveat in
 * mask_luminance.frag).
 */
export interface LuminanceMask {
  kind: 'luminance';
  /** Inclusive luminance band [lo, hi], each 0..1. */
  range: [number, number];
  /** Feather width (0..1) applied on each side of the band. */
  feather: number;
}

/**
 * A colour-range mask: covers pixels whose colour is within `tolerance` of a
 * target `color` (picked with the eyedropper), feathering beyond it. Distance is
 * Euclidean in linear RGB (a documented approximation — a perceptual space is a
 * refinement). Image-driven, so no on-canvas handles. `color` is linear RGB.
 */
export interface ColorRangeMask {
  kind: 'colorRange';
  color: [number, number, number];
  /** Colour distance covered fully (0..1-ish; linear-RGB units). */
  tolerance: number;
  /** Feather distance beyond the tolerance (0..1). */
  feather: number;
}

/**
 * One brush stamp ("dab"): a soft round spot painted (or erased) at a normalised
 * image point. Pointer sampling drops one dab per move; overlapping dabs read as a
 * continuous stroke. `radius` is normalised (fraction of the image); the feather
 * ramp is shared by the whole mask.
 */
export interface BrushDab {
  x: number;
  y: number;
  /** Dab radius in normalised image units. */
  radius: number;
  /** Erase subtracts coverage instead of adding it (`Alt` while painting). */
  erase: boolean;
}

/**
 * A brush mask: coverage painted by hand as a list of soft round dabs. Paint dabs
 * add coverage, erase dabs subtract it. Position-driven (like the geometric masks)
 * but with no draggable handles — the canvas is the handle. Feather (0..1) softens
 * every dab edge.
 */
export interface BrushMask {
  kind: 'brush';
  dabs: BrushDab[];
  feather: number;
}

/**
 * Subject or sky selection. Only says *which* analysis map to use: the per-pixel
 * coverage lives in the per-photo analysis store (`library/db` `AnalysisMap`), so
 * the mask itself is tiny and serialises as plain JSON.
 */
export interface AiMask {
  kind: 'subject' | 'sky';
}

/**
 * Selects a band of distance from the camera using the photo's depth map (also in
 * the analysis store). Depth is relative, normalised per image.
 */
export interface DepthMask {
  kind: 'depth';
  /** [near, far] in 0..1 where 0 = nearest and 1 = farthest. */
  range: [number, number];
  /** Soft edge width, 0..1. */
  feather: number;
}

export type Mask =
  LinearMask | RadialMask | LuminanceMask | ColorRangeMask | BrushMask | AiMask | DepthMask;

/** Cap on dabs rasterised per brush mask (matches the shader loop bound). */
export const MAX_BRUSH_DABS = 1024;

/**
 * Edge refinement applied to a local's final coverage (after components are
 * combined), so it works for every mask kind. Both neutral at 0.
 */
export interface MaskRefine {
  /** Softens the edge: blur radius as a share of the photo's long edge, 0..1. */
  feather: number;
  /** Moves the edge: negative shrinks the selection, positive grows it, -1..1. */
  edge: number;
}

/** One local adjustment: a mask, the edits it applies, and whether to invert coverage. */
export interface LocalAdjustment {
  id: string;
  mask: Mask;
  /** Any subset of the global edit params, overriding the global value where set. */
  params: Partial<EditParams>;
  /** When true, the edit applies to `1 - coverage` (outside the mask). */
  invert: boolean;
  /** User-facing name; absent = derived from the first component's kind. */
  name?: string;
  /** Extra components folded into `mask` in order (add = union, subtract = cut out). */
  components?: MaskComponent[];
  /** Feather/Edge refinement of the combined coverage; absent = none. */
  refine?: MaskRefine;
}

/** One extra mask combined into a local adjustment's composite coverage. */
export interface MaskComponent {
  id: string;
  mask: Mask;
  mode: 'add' | 'subtract';
}

/** The mask being edited: a component's, or the local's own when `componentId` is null. */
export function maskOf(local: LocalAdjustment, componentId: string | null): Mask {
  return (componentId && local.components?.find((c) => c.id === componentId)?.mask) || local.mask;
}

/** A fresh component of `kind` combined with `mode`. */
export function makeMaskComponent(kind: Mask['kind'], mode: MaskComponent['mode']): MaskComponent {
  return {
    id: `comp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mask: defaultMask(kind),
    mode,
  };
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Hermite smoothstep between `e0` and `e1`. Matches the GLSL builtin. */
function smoothstep(e0: number, e1: number, x: number): number {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/** Coverage (0..1) of a linear mask at a normalised image point. */
export function linearCoverage(mask: LinearMask, x: number, y: number): number {
  const dx = mask.p1.x - mask.p0.x;
  const dy = mask.p1.y - mask.p0.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 1; // degenerate band: treat as fully covered
  // Projection onto the p0→p1 axis: 0 at p0, 1 at p1.
  const t = ((x - mask.p0.x) * dx + (y - mask.p0.y) * dy) / len2;
  return 1 - smoothstep(0, 1, clamp01(t));
}

/** Coverage (0..1) of a radial mask at a normalised image point. */
export function radialCoverage(mask: RadialMask, x: number, y: number): number {
  const cx = x - mask.center.x;
  const cy = y - mask.center.y;
  // Rotate into the ellipse's frame (by -rotation).
  const cos = Math.cos(-mask.rotation);
  const sin = Math.sin(-mask.rotation);
  const rx = (cx * cos - cy * sin) / (mask.radiusX || 1e-6);
  const ry = (cx * sin + cy * cos) / (mask.radiusY || 1e-6);
  const d = Math.hypot(rx, ry); // 1 at the ellipse edge
  const inner = 1 - clamp01(mask.feather);
  if (d <= inner) return 1;
  if (d >= 1) return 0;
  return 1 - smoothstep(inner, 1, d);
}

/** Coverage (0..1) of a luminance mask for a pixel of luminance `lum` (0..1). */
export function luminanceCoverage(mask: LuminanceMask, lum: number): number {
  const [lo, hi] = mask.range;
  const f = Math.max(1e-4, clamp01(mask.feather));
  // 1 inside [lo,hi]; ramp down over `f` on each side.
  return smoothstep(lo - f, lo, lum) * (1 - smoothstep(hi, hi + f, lum));
}

/** Coverage (0..1) of a colour-range mask for a linear-RGB pixel. */
export function colorRangeCoverage(mask: ColorRangeMask, r: number, g: number, b: number): number {
  const [cr, cg, cb] = mask.color;
  const d = Math.hypot(r - cr, g - cg, b - cb);
  const f = Math.max(1e-4, clamp01(mask.feather));
  return 1 - smoothstep(mask.tolerance, mask.tolerance + f, d);
}

/** Coverage (0..1) of a brush mask at a normalised image point. Mirrors mask_brush.frag. */
export function brushCoverage(mask: BrushMask, x: number, y: number): number {
  const f = Math.max(1e-4, clamp01(mask.feather));
  let paint = 0;
  let erase = 0;
  for (const dab of mask.dabs) {
    const d = Math.hypot(x - dab.x, y - dab.y) / (dab.radius || 1e-6);
    const c = 1 - smoothstep(1 - f, 1, d);
    if (dab.erase) erase = Math.max(erase, c);
    else paint = Math.max(paint, c);
  }
  return clamp01(paint - erase);
}

/**
 * Flattens a brush mask's dabs into an RGBA data texture payload for the GPU:
 * one texel per dab (xy = centre, z = radius, w = ±1 paint/erase). When there are
 * more than `MAX_BRUSH_DABS`, keeps an evenly-spaced subset.
 * ponytail: naive decimation (every Nth dab); a stroke-aware simplify is the
 * upgrade if long strokes ever visibly thin out.
 */
export function brushDabTexels(mask: BrushMask): { data: Float32Array; count: number } {
  const all = mask.dabs;
  const step = all.length > MAX_BRUSH_DABS ? all.length / MAX_BRUSH_DABS : 1;
  const data = new Float32Array(MAX_BRUSH_DABS * 4);
  let count = 0;
  for (let i = 0; count < MAX_BRUSH_DABS && Math.floor(i) < all.length; i += step) {
    const dab = all[Math.floor(i)]!;
    data[count * 4] = dab.x;
    data[count * 4 + 1] = dab.y;
    data[count * 4 + 2] = dab.radius;
    data[count * 4 + 3] = dab.erase ? -1 : 1;
    count++;
  }
  return { data, count };
}

/**
 * Coverage of a *geometric* mask at a point, before `LocalAdjustment.invert`.
 * Image-driven masks (luminance, colour range) depend on the pixel, not position,
 * so they return 1 here and are evaluated per-pixel in the shader instead.
 */
export function maskCoverage(mask: Mask, x: number, y: number): number {
  if (mask.kind === 'linear') return linearCoverage(mask, x, y);
  if (mask.kind === 'radial') return radialCoverage(mask, x, y);
  if (mask.kind === 'brush') return brushCoverage(mask, x, y);
  return 1;
}

/** A default linear mask: a horizontal top-to-bottom gradient across the frame. */
export function defaultLinearMask(): LinearMask {
  return { kind: 'linear', p0: { x: 0.5, y: 0.35 }, p1: { x: 0.5, y: 0.65 } };
}

/** A default radial mask: a centred ellipse covering the middle of the frame. */
export function defaultRadialMask(): RadialMask {
  return {
    kind: 'radial',
    center: { x: 0.5, y: 0.5 },
    radiusX: 0.3,
    radiusY: 0.3,
    rotation: 0,
    feather: 0.5,
  };
}

/** A default luminance mask targeting the midtones. */
export function defaultLuminanceMask(): LuminanceMask {
  return { kind: 'luminance', range: [0.25, 0.75], feather: 0.15 };
}

/** A default colour-range mask targeting mid-grey until the eyedropper is used. */
export function defaultColorRangeMask(): ColorRangeMask {
  return { kind: 'colorRange', color: [0.18, 0.18, 0.18], tolerance: 0.3, feather: 0.15 };
}

/** A default (empty) brush mask: paint onto it on the canvas. */
export function defaultBrushMask(): BrushMask {
  return { kind: 'brush', dabs: [], feather: 0.5 };
}

/** A subject or sky mask; it covers nothing until its analysis map has been computed. */
export function defaultAiMask(kind: 'subject' | 'sky'): AiMask {
  return { kind };
}

/** A default depth mask selecting the nearer half of the scene. */
export function defaultDepthMask(): DepthMask {
  return { kind: 'depth', range: [0, 0.5], feather: 0.15 };
}

function defaultMask(kind: Mask['kind']): Mask {
  if (kind === 'linear') return defaultLinearMask();
  if (kind === 'radial') return defaultRadialMask();
  if (kind === 'luminance') return defaultLuminanceMask();
  if (kind === 'brush') return defaultBrushMask();
  if (kind === 'subject' || kind === 'sky') return defaultAiMask(kind);
  if (kind === 'depth') return defaultDepthMask();
  return defaultColorRangeMask();
}

/** A fresh local adjustment with a default mask of `kind` and no edits yet. */
export function makeLocal(kind: Mask['kind']): LocalAdjustment {
  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    mask: defaultMask(kind),
    params: {},
    invert: false,
  };
}
