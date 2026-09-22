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
import { clampToRange, createDefaultEdits } from '@/edits/ranges';
import type { EditKey, EditParams } from '@/edits/types';

const INITIAL_PARAMS = createDefaultEdits(false);

/** The mutable edit fields carried by a snapshot, for undo/redo/jump to restore. */
function snapshotState(
  snapshot: EditSnapshot,
): Pick<EditSnapshot, 'params' | 'geometry' | 'curve'> {
  return { params: snapshot.params, geometry: snapshot.geometry, curve: snapshot.curve };
}

interface EditState {
  /** The current adjustments. Replaced wholesale on every change (immutable). */
  params: EditParams;
  /** Crop, 90° rotation and flips. Separate from `params` because crop is not a scalar. */
  geometry: Geometry;
  /** Tone curve: master + per-channel R/G/B points. Separate from `params` (not scalar). */
  curve: ChannelCurves;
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
  /** Clears crop, rotation and flips. */
  resetGeometry: () => void;
  /** Restores every adjustment and the geometry to defaults. */
  reset: () => void;
  /** Resets everything to defaults and records it as one undo step. */
  resetAll: () => void;
  /** The last copied settings, or null. */
  clipboard: EditSnapshot | null;
  /** Copies the current params + geometry for pasting onto another photo. */
  copySettings: () => void;
  /** Applies the copied settings (if any) as one undo step. */
  pasteSettings: () => void;
  /**
   * Replaces the whole edit state (params + geometry) and starts a fresh history
   * seeded from it. Used when opening a photo, so edits are per-photo: the new
   * photo's stored edits (or defaults) replace the previous photo's, and undo
   * cannot step back into the previous photo.
   */
  loadState: (state: EditSnapshot) => void;
  /**
   * Replaces params + geometry and records it as one undo step. Used to restore a
   * named version, so the restore is itself undoable (unlike `loadState`, which
   * starts a fresh history on photo open).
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

export const useEditStore = create<EditState>()((set) => ({
  // Rendered files (JPEG/PNG) are the only inputs today; RAW defaults arrive with the decoder.
  params: INITIAL_PARAMS,
  geometry: IDENTITY_GEOMETRY,
  curve: defaultChannelCurves(),
  history: createHistory({
    params: INITIAL_PARAMS,
    geometry: IDENTITY_GEOMETRY,
    curve: defaultChannelCurves(),
  }),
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
  setCurve: (channel, points) =>
    set((state) => ({ curve: { ...state.curve, [channel]: points } })),
  resetGeometry: () => set({ geometry: IDENTITY_GEOMETRY }),
  reset: () =>
    set({ params: createDefaultEdits(false), geometry: IDENTITY_GEOMETRY, curve: defaultChannelCurves() }),
  resetAll: () =>
    set((state) => {
      const params = createDefaultEdits(false);
      const geometry = IDENTITY_GEOMETRY;
      const curve = defaultChannelCurves();
      return {
        params,
        geometry,
        curve,
        history: pushHistory(
          state.history,
          { params, geometry, curve },
          'Reset all',
          null,
          Date.now(),
        ),
      };
    }),
  clipboard: null,
  copySettings: () =>
    set((state) => ({
      clipboard: { params: state.params, geometry: state.geometry, curve: state.curve },
    })),
  pasteSettings: () =>
    set((state) => {
      if (!state.clipboard) return state;
      const { params, geometry, curve } = state.clipboard;
      return {
        params,
        geometry,
        curve,
        history: pushHistory(
          state.history,
          { params, geometry, curve },
          'Paste settings',
          null,
          Date.now(),
        ),
      };
    }),
  loadState: ({ params, geometry, curve }) =>
    set({ params, geometry, curve, history: createHistory({ params, geometry, curve }) }),
  applyEdits: ({ params, geometry, curve }, label) =>
    set((state) => ({
      params,
      geometry,
      curve,
      history: pushHistory(state.history, { params, geometry, curve }, label, null, Date.now()),
    })),
  commit: (label, key = null) =>
    set((state) => ({
      history: pushHistory(
        state.history,
        { params: state.params, geometry: state.geometry, curve: state.curve },
        label,
        key,
        Date.now(),
      ),
    })),
  undo: () =>
    set((state) => {
      const history = undoHistory(state.history);
      const snapshot = currentSnapshot(history);
      return { history, ...snapshotState(snapshot) };
    }),
  redo: () =>
    set((state) => {
      const history = redoHistory(state.history);
      const snapshot = currentSnapshot(history);
      return { history, ...snapshotState(snapshot) };
    }),
  jumpTo: (index) =>
    set((state) => {
      const history = jumpToHistory(state.history, index);
      const snapshot = currentSnapshot(history);
      return { history, ...snapshotState(snapshot) };
    }),
}));
