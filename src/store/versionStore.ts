/**
 * Named versions for the photo on screen (idx56). Loaded when a photo opens,
 * persisted to its library record. Restoring a version applies it as one undo
 * step, so it survives — and is itself undoable through — the history.
 */
import { create } from 'zustand';
import { EditMigrationError, migrate, toEditState } from '@/edits/migrate';
import { makeVersion, type Version } from '@/edits/versions';
import { saveVersions } from '@/library/db';
import { useEditStore } from '@/store/editStore';

interface VersionState {
  /** The photo these versions belong to, or null when none is loaded. */
  photoId: string | null;
  versions: Version[];
  /** Loads the versions for a freshly opened photo (or clears them). */
  setPhoto: (photoId: string | null, versions: Version[]) => void;
  /** Saves the current edits as a new named version. */
  create: (name: string) => void;
  /** Renames a version. */
  rename: (id: string, name: string) => void;
  /** Deletes a version. */
  remove: (id: string) => void;
  /** Restores a version's edits as one undo step. */
  restore: (id: string) => void;
}

export const useVersionStore = create<VersionState>()((set, get) => ({
  photoId: null,
  versions: [],
  setPhoto: (photoId, versions) => set({ photoId, versions }),
  create: (name) => {
    const { photoId, versions } = get();
    if (!photoId) return;
    const { params, geometry, curve, locals, retouch, redEye, patches } = useEditStore.getState();
    const next = [
      ...versions,
      makeVersion(name, toEditState(params, geometry, curve, locals, retouch, patches, redEye)),
    ];
    set({ versions: next });
    void saveVersions(photoId, next);
  },
  rename: (id, name) => {
    const { photoId, versions } = get();
    if (!photoId) return;
    const next = versions.map((version) => (version.id === id ? { ...version, name } : version));
    set({ versions: next });
    void saveVersions(photoId, next);
  },
  remove: (id) => {
    const { photoId, versions } = get();
    if (!photoId) return;
    const next = versions.filter((version) => version.id !== id);
    set({ versions: next });
    void saveVersions(photoId, next);
  },
  restore: (id) => {
    const version = get().versions.find((candidate) => candidate.id === id);
    if (!version) return;
    try {
      const state = migrate(version.edits);
      useEditStore.getState().applyEdits(
        {
          params: state.global,
          geometry: state.geometry,
          curve: state.curve,
          locals: state.locals,
          retouch: state.retouch,
          redEye: state.redEye ?? [],
          patches: state.patches,
        },
        `Restore "${version.name}"`,
      );
    } catch (error) {
      if (!(error instanceof EditMigrationError)) throw error;
      console.warn(`Could not restore version "${version.name}": ${error.message}`);
    }
  },
}));
