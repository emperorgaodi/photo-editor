/**
 * The edit parameters for the photo on screen. This is the seam every slider
 * plugs into: a `setParam` produces a new `params` object, the render loop
 * subscribes outside React (see `Viewport`), and the image re-renders.
 *
 * Session-only for now; persistence and per-photo edits arrive with the library
 * (M6) and history (M2 undo). Values are clamped to their documented range on the
 * way in, so nothing downstream has to re-validate.
 */
import { create } from 'zustand';
import { clampToRange, createDefaultEdits } from '@/edits/ranges';
import type { EditKey, EditParams } from '@/edits/types';

interface EditState {
  /** The current adjustments. Replaced wholesale on every change (immutable). */
  params: EditParams;
  /** Sets one field, clamped to its range. */
  setParam: (key: EditKey, value: number) => void;
  /** Sets several fields at once (presets, eyedropper), each clamped. One update. */
  setParams: (partial: Partial<EditParams>) => void;
  /** Restores every field to its default. */
  reset: () => void;
}

export const useEditStore = create<EditState>()((set) => ({
  // Rendered files (JPEG/PNG) are the only inputs today; RAW defaults arrive with the decoder.
  params: createDefaultEdits(false),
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
  reset: () => set({ params: createDefaultEdits(false) }),
}));
