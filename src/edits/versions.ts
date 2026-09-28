/**
 * Versions: named snapshots of a photo's edits (idx56). Distinct from undo
 * history — a version is a deliberate save point that survives undo/redo and a
 * reload. Pure and framework-free (ARCHITECTURE §1); persistence lives in
 * `library/db.ts` on the photo record, restore in `store/versionStore.ts`.
 */
import type { EditState } from '@/edits/migrate';

/** One saved snapshot of a photo's edits. */
export interface Version {
  /** Stable id for the life of the photo record. */
  id: string;
  name: string;
  /** When it was saved, epoch ms. */
  createdAt: number;
  /** The captured edits (a full, versioned `EditState`). */
  edits: EditState;
}

/** Builds a version capturing `edits` under `name`. */
export function makeVersion(name: string, edits: EditState): Version {
  return {
    id: `version-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    createdAt: Date.now(),
    edits,
  };
}
