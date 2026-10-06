/**
 * Manual collections for the library (#85). Stored in localStorage —
 * avoids bumping the IndexedDB schema version for a list of name+id arrays.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface Collection {
  id: string;
  name: string;
  photoIds: string[];
}

interface CollectionsState {
  collections: Collection[];
  /** ID of the active collection, or null to show all photos. */
  activeCollectionId: string | null;
  createCollection: (name: string) => void;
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
          collections: [
            ...state.collections,
            { id: `col_${Date.now()}`, name, photoIds: [] },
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
