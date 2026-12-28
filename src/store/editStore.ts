/**
 * The edit parameters for the photo on screen. This is the seam every slider
 * plugs into: a `setParam` produces a new `params` object, the render loop
 * subscribes outside React (see `Viewport`), and the image re-renders.
 *
 * Edits are per-photo: `loadState` swaps the whole state when a photo opens, and
 * `app/editPersistence.ts` autosaves it to IndexedDB. Values are clamped to their
 * documented range on the way in, so nothing downstream has to re-validate.
 */
import { create } from 'zustand';
import {
  defaultChannelCurves,
  type ChannelCurves,
  type CurveChannel,
  type CurvePoint,
} from '@/edits/curve';
import { addRotation, IDENTITY_GEOMETRY, type CropRect, type Geometry } from '@/edits/geometry';
import {
  createHistory,
  currentSnapshot,
  jumpToHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type EditSnapshot,
  type History,
} from '@/edits/history';
import {
  makeLocal,
  type LocalAdjustment,
  type Mask,
  type MaskComponent,
  type MaskRefine,
} from '@/edits/mask';
import {
  makeRetouchSpot,
  type RetouchDisc,
  type RetouchPoint,
  type RetouchSpot,
} from '@/edits/retouch';
import { makeRedEyeSpot, type RedEyeSpot } from '@/edits/redEye';
import type { RasterPatch } from '@/edits/patch';
import { clampToRange, createDefaultEdits, EDIT_RANGES } from '@/edits/ranges';
import type { EditKey, EditParams } from '@/edits/types';

const INITIAL_PARAMS = createDefaultEdits(false);

/** The mutable edit fields carried by a snapshot, for undo/redo/jump to restore. */
function snapshotState(
  snapshot: EditSnapshot,
): Pick<
  EditSnapshot,
  'params' | 'geometry' | 'curve' | 'locals' | 'retouch' | 'patches' | 'redEye'
> {
  return {
    params: snapshot.params,
    geometry: snapshot.geometry,
    curve: snapshot.curve,
    locals: snapshot.locals,
    retouch: snapshot.retouch,
    patches: snapshot.patches,
    redEye: snapshot.redEye,
  };
}

/** Replaces the local with `id` by running `fn` over it (immutably). */
function mapLocal(
  locals: LocalAdjustment[],
  id: string,
  fn: (local: LocalAdjustment) => LocalAdjustment,
): LocalAdjustment[] {
  return locals.map((local) => (local.id === id ? fn(local) : local));
}

interface EditState {
  /** The current adjustments. Replaced wholesale on every change (immutable). */
  params: EditParams;
  /** Crop, 90° rotation and flips. Separate from `params` because crop is not a scalar. */
  geometry: Geometry;
  /** Tone curve: master + per-channel R/G/B points. Separate from `params` (not scalar). */
  curve: ChannelCurves;
  /** Local adjustments (masked edits), applied in order after the global chain. */
  locals: LocalAdjustment[];
  /** Retouch spots (heal/clone), applied to the linear source before every pass. */
  retouch: RetouchSpot[];
  /** Red-eye correction spots. */
  redEye: RedEyeSpot[];
  /** Raster patches (content-aware fill), baked onto the source before rendering. */
  patches: RasterPatch[];
  /** Undo/redo stack. Grows on `commit`, not on every live change. */
  history: History;
  /** Sets one field, clamped to its range. Live; commit on the interaction boundary. */
  setParam: (key: EditKey, value: number) => void;
  /** Sets several fields at once (presets, eyedropper), each clamped. One update. */
  setParams: (partial: Partial<EditParams>) => void;
  /** Adds clockwise quarter turns (negative for counter-clockwise). */
  rotateBy: (turns: number) => void;
  /** Mirrors the image left↔right. */
  toggleFlipH: () => void;
  /** Mirrors the image top↔bottom. */
  toggleFlipV: () => void;
  /** Sets the crop rectangle (normalised 0..1 of the unrotated source). */
  setCrop: (crop: CropRect) => void;
  /** Replaces one channel's tone-curve points. Live; commit on the interaction boundary. */
  setCurve: (channel: CurveChannel, points: CurvePoint[]) => void;
  /** Adds a new local adjustment with a default mask, as one undo step. */
  /** Adds a local with a default mask of `kind` (or the given precomputed `mask`), as one undo step. */
  addLocal: (kind: Mask['kind'], mask?: Mask) => void;
  /** Adds an add/subtract component to a local's composite mask, as one undo step. */
  addLocalComponent: (id: string, component: MaskComponent) => void;
  /** Removes a component from a local's composite mask, as one undo step. */
  removeLocalComponent: (id: string, componentId: string) => void;
  /** Renames a local (blank clears the custom name), as one undo step. */
  renameLocal: (id: string, name: string) => void;
  /** Removes a local adjustment by id, as one undo step. */
  removeLocal: (id: string) => void;
  /** Replaces a local's mask geometry. Live; commit on the interaction boundary. */
  setLocalMask: (id: string, mask: Mask, componentId?: string | null) => void;
  /**
   * Sets a local's Feather and/or Edge refinement (clamped; a neutral result drops it).
   * Live; commit on the interaction boundary.
   */
  setLocalRefine: (id: string, refine: Partial<MaskRefine>) => void;
  /** Sets one clamped param on a local. Live; commit on the interaction boundary. */
  setLocalParam: (id: string, key: EditKey, value: number) => void;
  /** Flips a local's inside/outside coverage, as one undo step. */
  toggleLocalInvert: (id: string) => void;
  /** Adds a retouch spot from a destination disc and source point, as one undo step. */
  addRetouch: (
    kind: 'heal' | 'clone',
    dst: RetouchDisc,
    src: RetouchPoint,
    feather?: number,
  ) => void;
  /** Patches a retouch spot's fields (drag dst/src, feather/opacity). Live; commit on release. */
  updateRetouch: (id: string, patch: Partial<Omit<RetouchSpot, 'id'>>) => void;
  /** Removes a retouch spot by id, as one undo step. */
  removeRetouch: (id: string) => void;
  /** Adds a red-eye correction spot, as one undo step. */
  addRedEye: (x: number, y: number, radius: number) => void;
  /** Patches a red-eye spot's fields. Live; commit on release. */
  updateRedEye: (id: string, patch: Partial<Omit<RedEyeSpot, 'id'>>) => void;
  /** Removes a red-eye spot by id, as one undo step. */
  removeRedEye: (id: string) => void;
  /** Adds a content-aware-fill patch, as one undo step. */
  addPatch: (patch: RasterPatch, label?: string) => void;
  /** Removes every fill patch, as one undo step. */
  clearPatches: () => void;
  /** Clears crop, rotation and flips. */
  resetGeometry: () => void;
  /** Restores every adjustment and the geometry to defaults. */
  reset: () => void;
  /** Resets everything to defaults and records it as one undo step. */
  resetAll: () => void;
  /** Resets only the params fields named in `keys` to their defaults, as one undo step. */
  resetGroup: (keys: readonly string[]) => void;
  /** The last copied settings, or null. */
  clipboard: EditSnapshot | null;
  /** Copies the current edits for pasting onto another photo. */
  copySettings: () => void;
  /** Applies the copied settings (if any) as one undo step. */
  pasteSettings: () => void;
  /**
   * Replaces the whole edit state and starts a fresh history seeded from it. Used
   * when opening a photo, so edits are per-photo: the new photo's stored edits (or
   * defaults) replace the previous photo's, and undo cannot cross photos.
   */
  loadState: (state: EditSnapshot) => void;
  /**
   * Replaces the edit state and records it as one undo step. Used to restore a
   * named version, so the restore is itself undoable (unlike `loadState`).
   */
  applyEdits: (state: EditSnapshot, label: string) => void;
  /** Records the current state as an undo step. `key` coalesces repeats of one control. */
  commit: (label: string, key?: string | null) => void;
  /** Steps back/forward through history, restoring that snapshot. */
  undo: () => void;
  redo: () => void;
  /** Jumps to a history entry by index. */
  jumpTo: (index: number) => void;
}

const INITIAL_SNAPSHOT: EditSnapshot = {
  params: INITIAL_PARAMS,
  geometry: IDENTITY_GEOMETRY,
  curve: defaultChannelCurves(),
  locals: [],
  retouch: [],
  redEye: [],
  patches: [],
};

export const useEditStore = create<EditState>()((set) => ({
  // Rendered files (JPEG/PNG) are the only inputs today; RAW defaults arrive with the decoder.
  params: INITIAL_PARAMS,
  geometry: IDENTITY_GEOMETRY,
  curve: defaultChannelCurves(),
  locals: [],
  retouch: [],
  redEye: [],
  patches: [],
  history: createHistory(INITIAL_SNAPSHOT),
  setParam: (key, value) =>
    set((state) => ({ params: { ...state.params, [key]: clampToRange(key, value) } })),
  setParams: (partial) =>
    set((state) => {
      const next = { ...state.params };
      for (const key of Object.keys(partial) as EditKey[]) {
        const value = partial[key];
        if (value !== undefined) next[key] = clampToRange(key, value);
      }
      return { params: next };
    }),
  rotateBy: (turns) =>
    set((state) => ({
      geometry: { ...state.geometry, rotate90: addRotation(state.geometry.rotate90, turns) },
    })),
  toggleFlipH: () =>
    set((state) => ({ geometry: { ...state.geometry, flipH: !state.geometry.flipH } })),
  toggleFlipV: () =>
    set((state) => ({ geometry: { ...state.geometry, flipV: !state.geometry.flipV } })),
  setCrop: (crop) => set((state) => ({ geometry: { ...state.geometry, crop } })),
  setCurve: (channel, points) => set((state) => ({ curve: { ...state.curve, [channel]: points } })),
  addLocal: (kind, mask) =>
    set((state) => {
      const created = makeLocal(kind);
      const locals = [...state.locals, mask ? { ...created, mask } : created];
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Add mask',
          null,
          Date.now(),
        ),
      };
    }),
  removeLocal: (id) =>
    set((state) => {
      const locals = state.locals.filter((local) => local.id !== id);
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Delete mask',
          null,
          Date.now(),
        ),
      };
    }),
  setLocalMask: (id, mask, componentId) =>
    set((state) => ({
      locals: mapLocal(state.locals, id, (local) =>
        componentId
          ? {
              ...local,
              components: local.components?.map((c) => (c.id === componentId ? { ...c, mask } : c)),
            }
          : { ...local, mask },
      ),
    })),
  setLocalRefine: (id, refine) =>
    set((state) => ({
      locals: mapLocal(state.locals, id, (local) => {
        const feather = Math.min(1, Math.max(0, refine.feather ?? local.refine?.feather ?? 0));
        const edge = Math.min(1, Math.max(-1, refine.edge ?? local.refine?.edge ?? 0));
        const next = { ...local };
        if (feather === 0 && edge === 0) delete next.refine;
        else next.refine = { feather, edge };
        return next;
      }),
    })),
  addLocalComponent: (id, component) =>
    set((state) => {
      const locals = mapLocal(state.locals, id, (local) => ({
        ...local,
        components: [...(local.components ?? []), component],
      }));
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Add to mask',
          null,
          Date.now(),
        ),
      };
    }),
  removeLocalComponent: (id, componentId) =>
    set((state) => {
      const locals = mapLocal(state.locals, id, (local) => ({
        ...local,
        components: local.components?.filter((c) => c.id !== componentId),
      }));
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Remove from mask',
          null,
          Date.now(),
        ),
      };
    }),
  renameLocal: (id, name) =>
    set((state) => {
      const trimmed = name.trim();
      const locals = mapLocal(state.locals, id, (local) => {
        const rest = { ...local };
        delete rest.name;
        return trimmed ? { ...rest, name: trimmed } : rest;
      });
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Rename mask',
          null,
          Date.now(),
        ),
      };
    }),
  setLocalParam: (id, key, value) =>
    set((state) => ({
      locals: mapLocal(state.locals, id, (local) => ({
        ...local,
        params: { ...local.params, [key]: clampToRange(key, value) },
      })),
    })),
  toggleLocalInvert: (id) =>
    set((state) => {
      const locals = mapLocal(state.locals, id, (local) => ({ ...local, invert: !local.invert }));
      return {
        locals,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), locals },
          'Invert mask',
          null,
          Date.now(),
        ),
      };
    }),
  addRetouch: (kind, dst, src, feather) =>
    set((state) => {
      const retouch = [...state.retouch, makeRetouchSpot(kind, dst, src, feather)];
      return {
        retouch,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), retouch },
          'Retouch',
          null,
          Date.now(),
        ),
      };
    }),
  updateRetouch: (id, patch) =>
    set((state) => ({
      retouch: state.retouch.map((spot) => (spot.id === id ? { ...spot, ...patch } : spot)),
    })),
  removeRetouch: (id) =>
    set((state) => {
      const retouch = state.retouch.filter((spot) => spot.id !== id);
      return {
        retouch,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), retouch },
          'Delete retouch',
          null,
          Date.now(),
        ),
      };
    }),
  addRedEye: (x, y, radius) =>
    set((state) => {
      const redEye = [...state.redEye, makeRedEyeSpot(x, y, radius)];
      return {
        redEye,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), redEye },
          'Red eye',
          null,
          Date.now(),
        ),
      };
    }),
  updateRedEye: (id, patch) =>
    set((state) => ({
      redEye: state.redEye.map((spot) => (spot.id === id ? { ...spot, ...patch } : spot)),
    })),
  removeRedEye: (id) =>
    set((state) => {
      const redEye = state.redEye.filter((spot) => spot.id !== id);
      return {
        redEye,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), redEye },
          'Delete red eye',
          null,
          Date.now(),
        ),
      };
    }),
  addPatch: (patch, label = 'Content-aware fill') =>
    set((state) => {
      const patches = [...state.patches, patch];
      return {
        patches,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), patches },
          label,
          null,
          Date.now(),
        ),
      };
    }),
  clearPatches: () =>
    set((state) => {
      if (state.patches.length === 0) return state;
      const patches: RasterPatch[] = [];
      return {
        patches,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), patches },
          'Clear fills',
          null,
          Date.now(),
        ),
      };
    }),
  resetGeometry: () => set({ geometry: IDENTITY_GEOMETRY }),
  reset: () =>
    set({
      params: createDefaultEdits(false),
      geometry: IDENTITY_GEOMETRY,
      curve: defaultChannelCurves(),
      locals: [],
      retouch: [],
      redEye: [],
      patches: [],
    }),
  resetAll: () =>
    set((state) => {
      const next = {
        params: createDefaultEdits(false),
        geometry: IDENTITY_GEOMETRY,
        curve: defaultChannelCurves(),
        locals: [],
        retouch: [],
        redEye: [],
        patches: [],
      };
      return {
        ...next,
        history: pushHistory(state.history, next, 'Reset all', null, Date.now()),
      };
    }),
  resetGroup: (keys) =>
    set((state) => {
      const patch: Partial<EditParams> = {};
      for (const key of keys) {
        const k = key as keyof EditParams;
        const range = EDIT_RANGES[k];
        if (range !== undefined) (patch as Record<keyof EditParams, number>)[k] = range.default;
      }
      const next = { params: { ...state.params, ...patch } };
      return {
        params: next.params,
        history: pushHistory(
          state.history,
          { ...snapshotState(state), ...next },
          `Reset group`,
          null,
          Date.now(),
        ),
      };
    }),
  clipboard: null,
  copySettings: () => set((state) => ({ clipboard: snapshotState(state) })),
  pasteSettings: () =>
    set((state) => {
      if (!state.clipboard) return state;
      // Fill patches are pixels of the photo they were made on; this one keeps its own.
      const snapshot = { ...state.clipboard, patches: state.patches };
      return {
        ...snapshotState(snapshot),
        history: pushHistory(state.history, snapshot, 'Paste settings', null, Date.now()),
      };
    }),
  loadState: (snapshot) => set({ ...snapshotState(snapshot), history: createHistory(snapshot) }),
  applyEdits: (snapshot, label) =>
    set((state) => ({
      ...snapshotState(snapshot),
      history: pushHistory(state.history, snapshot, label, null, Date.now()),
    })),
  commit: (label, key = null) =>
    set((state) => ({
      history: pushHistory(state.history, snapshotState(state), label, key, Date.now()),
    })),
  undo: () =>
    set((state) => {
      const history = undoHistory(state.history);
      return { history, ...snapshotState(currentSnapshot(history)) };
    }),
  redo: () =>
    set((state) => {
      const history = redoHistory(state.history);
      return { history, ...snapshotState(currentSnapshot(history)) };
    }),
  jumpTo: (index) =>
    set((state) => {
      const history = jumpToHistory(state.history, index);
      return { history, ...snapshotState(currentSnapshot(history)) };
    }),
}));
