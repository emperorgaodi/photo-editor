/**
 * The catalogued photos shown in the Library grid, plus live import progress
 * (M6). This is a session-only view of the persisted `photos` store: `refresh`
 * re-reads it, and `importFiles` writes to it then refreshes.
 */
import { create } from 'zustand';
import { getAllPhotos } from '@/library/db';
import { importFiles as runImport, type ImportResult } from '@/library/importPhotos';

/** A grid entry: enough to list and open a photo without loading its blob. */
export interface LibraryPhoto {
  id: string;
  name: string;
  updatedAt: number;
}

interface LibraryState {
  photos: LibraryPhoto[];
  /** `{done,total}` while importing, else null. */
  progress: { done: number; total: number } | null;
  /** Re-reads the catalogue from IndexedDB. */
  refresh: () => Promise<void>;
  /** Imports files (dedup + persist), tracking progress, then refreshes the list. */
  importFiles: (files: readonly File[]) => Promise<ImportResult>;
}

export const useLibraryStore = create<LibraryState>()((set, get) => ({
  photos: [],
  progress: null,
  refresh: async () => {
    const records = await getAllPhotos();
    set({
      photos: records.map((r) => ({ id: r.id, name: r.name, updatedAt: r.updatedAt })),
    });
  },
  importFiles: async (files) => {
    set({ progress: { done: 0, total: files.length } });
    try {
      const result = await runImport(files, (done, total) => set({ progress: { done, total } }));
      await get().refresh();
      return result;
    } finally {
      set({ progress: null });
    }
  },
}));
