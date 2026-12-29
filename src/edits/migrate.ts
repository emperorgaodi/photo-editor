/**
 * Serialization and migration for stored edits (ARCHITECTURE §7).
 *
 * `EditState` is the JSON-compatible shape written to IndexedDB: no class
 * instances, no `Map`, no `Date`. Stored data is a trust boundary — it may have
 * been written by a buggy or older build — so `migrate` clamps every value to
 * its documented range, drops unknown keys, and fills missing fields with
 * defaults. A state from a newer build cannot be safely downgraded, so it is
 * refused rather than silently discarded.
 */
import {
  defaultChannelCurves,
  defaultCurve,
  type ChannelCurves,
  type CurveChannel,
  type CurvePoint,
} from '@/edits/curve';
import type { LocalAdjustment, Mask, MaskComponent, MaskRefine } from '@/edits/mask';
import type { RetouchSpot } from '@/edits/retouch';
import type { RedEyeSpot } from '@/edits/redEye';
import type { PatchRect, RasterPatch } from '@/edits/patch';
import {
  FULL_CROP,
  IDENTITY_GEOMETRY,
  type CropRect,
  type Geometry,
  type Rotate90,
} from '@/edits/geometry';
import { clampToRange, createDefaultEdits, EDIT_KEYS } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

/** The persisted edit state for one photo. */
export interface EditState {
  /** Schema version, currently 2. Bump when a field is renamed, removed or changes meaning. */
  version: number;
  /** Global adjustments (the Basic panel and effects). */
  global: EditParams;
  /** Crop, rotation and flips. */
  geometry: Geometry;
  /** Tone curve: master + per-channel R/G/B control points. */
  curve: ChannelCurves;
  /** Local adjustments (masked edits), applied in order after the global chain. */
  locals: LocalAdjustment[];
  /** Retouch spots (heal/clone), applied to the linear source before every pass. */
  retouch: RetouchSpot[];
  /** Raster patches (content-aware fill), baked onto the source before rendering. */
  patches: RasterPatch[];
  /** Red-eye correction spots. */
  redEye: RedEyeSpot[];
}

/** The version this build writes. */
export const CURRENT_VERSION = 2;

/** A migration upgrades a stored state from one version to the next. */
type Migration = (state: Record<string, unknown>) => Record<string, unknown>;

/** Keyed by the version being upgraded FROM. Ascending, pure, never deleted. */
const MIGRATIONS: Record<number, Migration> = {
  // v2 turned Lens Distortion round to match Lightroom.
  1: (state) => ({ ...state, global: flipLensDistortion(state.global) }),
};

/** Reverses a pre-v2 distortion value, so the photo it was saved with looks the same. */
export function flipLensDistortion<T>(params: T): T {
  if (!isRecord(params) || typeof params.lensDistortion !== 'number') return params;
  return { ...params, lensDistortion: 0 - params.lensDistortion };
}

/** Thrown when stored edits cannot be loaded (newer build, or unrecoverable shape). */
export class EditMigrationError extends Error {
  constructor(
    message: string,
    /** `newer` = from a newer build; `malformed` = not a recognisable state. */
    readonly code: 'newer' | 'malformed',
  ) {
    super(message);
    this.name = 'EditMigrationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isRotate90(value: unknown): value is Rotate90 {
  return value === 0 || value === 1 || value === 2 || value === 3;
}

/** Reads a normalised 0..1 crop dimension, falling back to `fallback` if unusable. */
function crop01(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

/** Rebuilds a valid crop from stored data, defaulting any bad field. */
function validateCrop(raw: unknown): CropRect {
  if (!isRecord(raw)) return FULL_CROP;
  return {
    x: crop01(raw.x, FULL_CROP.x),
    y: crop01(raw.y, FULL_CROP.y),
    width: crop01(raw.width, FULL_CROP.width),
    height: crop01(raw.height, FULL_CROP.height),
  };
}

/** Rebuilds a valid geometry from stored data; missing or malformed fields default. */
function validateGeometry(raw: unknown): Geometry {
  if (!isRecord(raw)) return IDENTITY_GEOMETRY;
  return {
    crop: validateCrop(raw.crop),
    rotate90: isRotate90(raw.rotate90) ? raw.rotate90 : 0,
    flipH: raw.flipH === true,
    flipV: raw.flipV === true,
  };
}

/** Rebuilds a valid point array from stored data; defaults if missing or unusable. */
function validatePoints(raw: unknown): CurvePoint[] {
  if (!Array.isArray(raw)) return defaultCurve();
  const points: CurvePoint[] = [];
  for (const entry of raw) {
    if (
      isRecord(entry) &&
      typeof entry.x === 'number' &&
      Number.isFinite(entry.x) &&
      typeof entry.y === 'number' &&
      Number.isFinite(entry.y)
    ) {
      points.push({ x: Math.min(1, Math.max(0, entry.x)), y: Math.min(1, Math.max(0, entry.y)) });
    }
  }
  // A curve needs at least two points to interpolate; fall back to identity otherwise.
  return points.length >= 2 ? points : defaultCurve();
}

/**
 * Rebuilds the tone curve from stored data. Accepts both the current per-channel
 * object and the legacy shape where `curve` was a bare master point array (which
 * becomes the master, R/G/B identity) — so photos edited before per-channel
 * curves still open unchanged, no version bump needed.
 */
function validateCurve(raw: unknown): ChannelCurves {
  if (Array.isArray(raw)) return { ...defaultChannelCurves(), master: validatePoints(raw) };
  if (!isRecord(raw)) return defaultChannelCurves();
  const curves = defaultChannelCurves();
  for (const channel of ['master', 'red', 'green', 'blue'] as CurveChannel[]) {
    if (channel in raw) curves[channel] = validatePoints(raw[channel]);
  }
  return curves;
}

/** A finite number from `raw`, or `fallback`. */
function num(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

/** A normalised point `{x,y}` from stored data (defaults to the centre). */
function point(raw: unknown): { x: number; y: number } {
  const r = isRecord(raw) ? raw : {};
  return { x: num(r.x, 0.5), y: num(r.y, 0.5) };
}

/** Rebuilds a valid mask, or `null` if the stored shape is unrecognised (drop the local). */
function validateMask(raw: unknown): Mask | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === 'linear') {
    return { kind: 'linear', p0: point(raw.p0), p1: point(raw.p1) };
  }
  if (raw.kind === 'radial') {
    return {
      kind: 'radial',
      center: point(raw.center),
      radiusX: num(raw.radiusX, 0.3),
      radiusY: num(raw.radiusY, 0.3),
      rotation: num(raw.rotation, 0),
      feather: Math.min(1, Math.max(0, num(raw.feather, 0.5))),
    };
  }
  if (raw.kind === 'luminance') {
    const r = Array.isArray(raw.range) ? raw.range : [];
    const lo = Math.min(1, Math.max(0, num(r[0], 0.25)));
    const hi = Math.min(1, Math.max(lo, num(r[1], 0.75)));
    return {
      kind: 'luminance',
      range: [lo, hi],
      feather: Math.min(1, Math.max(0, num(raw.feather, 0.15))),
    };
  }
  if (raw.kind === 'brush') {
    const rawDabs = Array.isArray(raw.dabs) ? raw.dabs : [];
    const dabs = [];
    for (const d of rawDabs) {
      if (!isRecord(d)) continue;
      dabs.push({
        x: num(d.x, 0.5),
        y: num(d.y, 0.5),
        radius: Math.min(1, Math.max(1e-4, num(d.radius, 0.05))),
        erase: d.erase === true,
      });
    }
    return { kind: 'brush', dabs, feather: Math.min(1, Math.max(0, num(raw.feather, 0.5))) };
  }
  if (raw.kind === 'subject' || raw.kind === 'sky') {
    // Only the selector is stored; the pixels live in the analysis store.
    return { kind: raw.kind };
  }
  if (raw.kind === 'depth') {
    const r = Array.isArray(raw.range) ? raw.range : [];
    const near = Math.min(1, Math.max(0, num(r[0], 0)));
    const far = Math.min(1, Math.max(near, num(r[1], 0.5)));
    return {
      kind: 'depth',
      range: [near, far],
      feather: Math.min(1, Math.max(0, num(raw.feather, 0.15))),
    };
  }
  if (raw.kind === 'colorRange') {
    const c = Array.isArray(raw.color) ? raw.color : [];
    return {
      kind: 'colorRange',
      color: [num(c[0], 0.18), num(c[1], 0.18), num(c[2], 0.18)],
      tolerance: Math.min(2, Math.max(0, num(raw.tolerance, 0.3))),
      feather: Math.min(1, Math.max(0, num(raw.feather, 0.15))),
    };
  }
  return null;
}

/** Validates a local's Feather/Edge refinement; `undefined` when absent or neutral. */
function validateRefine(raw: unknown): MaskRefine | undefined {
  if (!isRecord(raw)) return undefined;
  const feather = Math.min(1, Math.max(0, num(raw.feather, 0)));
  const edge = Math.min(1, Math.max(-1, num(raw.edge, 0)));
  return feather === 0 && edge === 0 ? undefined : { feather, edge };
}

/** Validates local adjustments; drops any with an unrecognised mask, clamps params. */
function validateLocals(raw: unknown): LocalAdjustment[] {
  if (!Array.isArray(raw)) return [];
  const locals: LocalAdjustment[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const mask = validateMask(entry.mask);
    if (!mask) continue;
    const params: Partial<EditParams> = {};
    const rawParams = isRecord(entry.params) ? entry.params : {};
    for (const key of EDIT_KEYS) {
      const value = rawParams[key];
      if (typeof value === 'number' && Number.isFinite(value))
        params[key] = clampToRange(key, value);
    }
    const components: MaskComponent[] = [];
    for (const c of Array.isArray(entry.components) ? entry.components : []) {
      if (!isRecord(c)) continue;
      const componentMask = validateMask(c.mask);
      if (!componentMask) continue;
      components.push({
        id: typeof c.id === 'string' ? c.id : `comp-${components.length}`,
        mask: componentMask,
        mode: c.mode === 'subtract' ? 'subtract' : 'add',
      });
    }
    const refine = validateRefine(entry.refine);
    locals.push({
      id: typeof entry.id === 'string' ? entry.id : `local-${locals.length}`,
      mask,
      params,
      invert: entry.invert === true,
      ...(typeof entry.name === 'string' && entry.name.trim() ? { name: entry.name.trim() } : {}),
      ...(components.length > 0 ? { components } : {}),
      ...(refine ? { refine } : {}),
    });
  }
  return locals;
}

/** Validates retouch spots; drops malformed entries, clamps every coordinate. */
function validateRetouch(raw: unknown): RetouchSpot[] {
  if (!Array.isArray(raw)) return [];
  const spots: RetouchSpot[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const dst = isRecord(entry.dst) ? entry.dst : {};
    const src = isRecord(entry.src) ? entry.src : {};
    spots.push({
      id: typeof entry.id === 'string' ? entry.id : `retouch-${spots.length}`,
      kind: entry.kind === 'clone' ? 'clone' : 'heal',
      dst: {
        x: num(dst.x, 0.5),
        y: num(dst.y, 0.5),
        r: Math.min(1, Math.max(1e-4, num(dst.r, 0.05))),
      },
      src: { x: num(src.x, 0.5), y: num(src.y, 0.5) },
      feather: Math.min(1, Math.max(0, num(entry.feather, 0.5))),
      opacity: Math.min(1, Math.max(0, num(entry.opacity, 1))),
    });
  }
  return spots;
}

/** A cropped patch's position: whole numbers >= 0, size >= 1. Anything else means "no rect". */
function validatePatchRect(raw: unknown): PatchRect | undefined {
  if (!isRecord(raw)) return undefined;
  const { x, y, width, height } = raw;
  const whole = (v: unknown, min: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min;
  if (!whole(x, 0) || !whole(y, 0) || !whole(width, 1) || !whole(height, 1)) return undefined;
  return { x, y, width, height };
}

/** Keeps only well-formed raster patches ({id, PNG blob, optional rect}); drops the rest. */
function validatePatches(raw: unknown): RasterPatch[] {
  if (!Array.isArray(raw)) return [];
  const patches: RasterPatch[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    if (typeof entry.id !== 'string') continue;
    if (typeof Blob === 'undefined' || !(entry.blob instanceof Blob)) continue;
    const rect = validatePatchRect(entry.rect);
    patches.push({ id: entry.id, blob: entry.blob, ...(rect ? { rect } : {}) });
  }
  return patches;
}

/** Fills gaps from defaults and clamps every field to its range (ARCHITECTURE §7). */
function validateGlobal(raw: unknown): EditParams {
  const params = createDefaultEdits(false);
  if (!isRecord(raw)) return params;
  for (const key of EDIT_KEYS) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      params[key] = clampToRange(key, value);
    }
  }
  return params;
}

/**
 * Upgrades a stored state to the current version and validates it.
 *
 * @throws {EditMigrationError} If the state is from a newer build (`newer`) or is
 *   not a recognisable object with a numeric version (`malformed`).
 */
export function migrate(stored: unknown): EditState {
  if (!isRecord(stored) || typeof stored.version !== 'number') {
    throw new EditMigrationError('Stored edits are not a recognisable state.', 'malformed');
  }
  if (stored.version > CURRENT_VERSION) {
    throw new EditMigrationError(
      `Stored edits are from a newer build (v${stored.version}). Update to open this photo.`,
      'newer',
    );
  }

  let state: Record<string, unknown> = stored;
  for (let from = state.version as number; from < CURRENT_VERSION; from += 1) {
    const step = MIGRATIONS[from];
    if (!step) {
      throw new EditMigrationError(`No migration from v${from}.`, 'malformed');
    }
    state = step(state);
  }

  return {
    version: CURRENT_VERSION,
    global: validateGlobal(state.global),
    geometry: validateGeometry(state.geometry),
    curve: validateCurve(state.curve),
    locals: validateLocals(state.locals),
    retouch: validateRetouch(state.retouch),
    patches: validatePatches(state.patches),
    redEye: validateRedEye(state.redEye),
  };
}

/** Validates red-eye spots; drops malformed entries. */
function validateRedEye(raw: unknown): RedEyeSpot[] {
  if (!Array.isArray(raw)) return [];
  const spots: RedEyeSpot[] = [];
  for (const entry of raw) {
    if (
      entry &&
      typeof entry === 'object' &&
      typeof entry.id === 'string' &&
      typeof entry.x === 'number' &&
      typeof entry.y === 'number' &&
      typeof entry.radius === 'number'
    ) {
      spots.push({
        id: entry.id,
        x: Math.min(1, Math.max(0, entry.x)),
        y: Math.min(1, Math.max(0, entry.y)),
        radius: Math.min(0.5, Math.max(0.005, entry.radius)),
        darken: typeof entry.darken === 'number' ? Math.min(1, Math.max(0, entry.darken)) : 1,
      });
    }
  }
  return spots;
}

/** Packages the live edit state for storage. */
export function toEditState(
  global: EditParams,
  geometry: Geometry,
  curve: ChannelCurves,
  locals: LocalAdjustment[] = [],
  retouch: RetouchSpot[] = [],
  patches: RasterPatch[] = [],
  redEye: RedEyeSpot[] = [],
): EditState {
  return { version: CURRENT_VERSION, global, geometry, curve, locals, retouch, patches, redEye };
}
