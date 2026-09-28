/**
 * The loaded 3D `.cube` LUT look, held session-only (not persisted, not in
 * undo/versions — a first cut; per-photo persistence is a follow-up). The render
 * loop reads `cube` and applies it as the final look pass.
 */
import { create } from 'zustand';
import type { CubeLut } from '@/edits/cubeLut';

interface LutState {
  /** The parsed LUT to apply, or null for none. */
  cube: CubeLut | null;
  /** The loaded file's display name, or null. */
  name: string | null;
  /** Sets the active LUT and its name. */
  setLut: (name: string, cube: CubeLut) => void;
  /** Clears the active LUT. */
  clear: () => void;
}

export const useLutStore = create<LutState>()((set) => ({
  cube: null,
  name: null,
  setLut: (name, cube) => set({ name, cube }),
  clear: () => set({ name: null, cube: null }),
}));
