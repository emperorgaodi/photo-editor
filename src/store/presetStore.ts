/**
 * User presets, persisted to localStorage (via safeStorage, which never throws).
 * Built-in presets live in `edits/presets.ts`; only user-created ones are stored
 * here. This is the one piece of edit state that persists before the IndexedDB
 * work (idx20) lands.
 */
import { create } from 'zustand';
import { makeUserPreset, type Preset } from '@/edits/presets';
import type { EditParams } from '@/edits/types';
import { safeStorage } from '@/store/safeStorage';

const STORAGE_KEY = 'photo-editor:presets';

/** Reads saved user presets, tolerating missing or corrupt data. */
function loadUserPresets(): Preset[] {
  const raw = safeStorage.getItem(STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as Preset[]) : [];
  } catch {
    return [];
  }
}

function persist(presets: Preset[]): void {
  safeStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
}

interface PresetState {
  userPresets: Preset[];
  /** Saves the given params as a named user preset. */
  savePreset: (name: string, params: EditParams) => void;
  /** Deletes a user preset by id. */
  deletePreset: (id: string) => void;
}

export const usePresetStore = create<PresetState>()((set) => ({
  userPresets: loadUserPresets(),
  savePreset: (name, params) =>
    set((state) => {
      const userPresets = [...state.userPresets, makeUserPreset(name, params)];
      persist(userPresets);
      return { userPresets };
    }),
  deletePreset: (id) =>
    set((state) => {
      const userPresets = state.userPresets.filter((preset) => preset.id !== id);
      persist(userPresets);
      return { userPresets };
    }),
}));
