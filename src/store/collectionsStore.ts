/**
 * Manual and smart collections for the library (#85, #122). Stored in localStorage.
 * Smart albums have `criteria` — they auto-populate from the library rather than
 * storing explicit photoIds.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { LibraryPhoto } from '@/store/libraryStore';

/** Criteria for a smart album. All non-undefined fields are ANDed together. */
export interface SmartCriteria {
  minRating?: number;
  flag?: 'pick' | 'reject';
  label?: string;
  format?: string;
}

export interface Collection {
  id: string;
  name: string;
  /** Explicit member list — empty for smart albums. */
  photoIds: string[];
  /** If set, this is a smart album: photoIds is ignored and members are derived. */
  criteria?: SmartCriteria;
}

/** Returns the IDs of photos that match a smart album's criteria. Pure. */
export function smartAlbumMembers(
  photos: readonly LibraryPhoto[],
  criteria: SmartCriteria,
): string[] {
  return photos
    .filter((p) => {
      if (criteria.minRating !== undefined && (p.rating ?? 0) < criteria.minRating) return false;
      if (criteria.flag !== undefined && p.flag !== criteria.flag) return false;
      if (criteria.label !== undefined && p.label !== criteria.label) return false;
      if (
        criteria.format !== undefined &&
        (p.format ?? '').toLowerCase() !== criteria.format.toLowerCase()
      )
        return false;
      return true;
    })
    .map((p) => p.id);
}

interface CollectionsState {
  collections: Collection[];
  /** ID of the active collection, or null to show all photos. */
  activeCollectionId: string | null;
  createCollection: (name: string) => void;
  createSmartAlbum: (name: string, criteria: SmartCriteria) => void;
  deleteCollection: (id: string) => void;
  renameCollection: (id: string, name: string) => void;
  addPhoto: (collectionId: string, photoId: string) => void;
  removePhoto: (collectionId: string, photoId: string) => void;
  setActive: (id: string | null) => void;
}

export const useCollectionsStore = create<CollectionsState>()(
  persist(
    (set) => ({
      collections: [],
      activeCollectionId: null,
      createCollection: (name) =>
        set((state) => ({
          collections: [...state.collections, { id: `col_${Date.now()}`, name, photoIds: [] }],
        })),
      createSmartAlbum: (name, criteria) =>
        set((state) => ({
          collections: [
            ...state.collections,
            { id: `smart_${Date.now()}`, name, photoIds: [], criteria },
          ],
        })),
      deleteCollection: (id) =>
        set((state) => ({
          collections: state.collections.filter((c) => c.id !== id),
          activeCollectionId: state.activeCollectionId === id ? null : state.activeCollectionId,
        })),
      renameCollection: (id, name) =>
        set((state) => ({
          collections: state.collections.map((c) => (c.id === id ? { ...c, name } : c)),
        })),
      addPhoto: (collectionId, photoId) =>
        set((state) => ({
          collections: state.collections.map((c) =>
            c.id === collectionId && !c.photoIds.includes(photoId)
              ? { ...c, photoIds: [...c.photoIds, photoId] }
              : c,
          ),
        })),
      removePhoto: (collectionId, photoId) =>
        set((state) => ({
          collections: state.collections.map((c) =>
            c.id === collectionId
              ? { ...c, photoIds: c.photoIds.filter((pid) => pid !== photoId) }
              : c,
          ),
        })),
      setActive: (id) => set({ activeCollectionId: id }),
    }),
    { name: 'lumina_collections' },
  ),
);
