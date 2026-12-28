/**
 * The catalogued photos shown in the Library grid, plus live import progress
 * (M6). This is a session-only view of the persisted `photos` store: `refresh`
 * re-reads it, and `importFiles` writes to it then refreshes.
 */
import { create } from 'zustand';
import {
  fileNameFromId,
  getAllPhotos,
  getDeletedPhotos,
  getBlob,
  getPhotoRecord,
  putBlob,
  putPhotoRecord,
  softDeletePhotoRecord,
  deletePhotoRecord,
  restorePhotoRecord,
  setPhotoAttributes,
  setPhotoFaces,
  type PhotoAttributes,
  setPhotoOrder,
} from '@/library/db';
import { importFiles as runImport, type ImportResult } from '@/library/importPhotos';
import { useJobStore } from '@/store/jobStore';
import { groupDuplicates } from '@/library/imageAnalysis';
import { detectFaceSummary, loadFaceModel } from '@/library/faceDetect';
import { hasClosedEyes, keeperScore, type FaceSummary } from '@/edits/faceAnalysis';

/** A grid entry: enough to list, organise and open a photo without its blob. */
export interface LibraryPhoto {
  id: string;
  name: string;
  folder?: string;
  order?: number;
  updatedAt: number;
  rating?: number;
  flag?: 'pick' | 'reject';
  label?: string;
  /** Blur score (M6); lower = blurrier. Absent until the thumbnail is analysed. */
  blurScore?: number;
  /** Perceptual hash (M6) for near-duplicate stacking. */
  dHash?: string;
  /** Detected format label (M6), e.g. 'TIFF', for the grid badge. */
  format?: string;
  /** Face cull signals (M6): face count, least-open eye, best smile. */
  faces?: FaceSummary;
}

/**
 * Below this blur score a photo counts as blurry (variance of Laplacian on the
 * 320px thumbnail). An approximate default; the grid exposes it as a slider.
 */
export const DEFAULT_BLUR_THRESHOLD = 40;

/** Max dHash Hamming distance for two photos to stack as near-duplicates (M6). */
export const DUPLICATE_MAX_DISTANCE = 6;

/** The colour labels a photo can carry, with their swatch colours. */
export const PHOTO_LABELS: ReadonlyArray<{ name: string; color: string }> = [
  { name: 'red', color: '#d9534f' },
  { name: 'yellow', color: '#e2b93b' },
  { name: 'green', color: '#5cb85c' },
  { name: 'blue', color: '#4a90d9' },
  { name: 'purple', color: '#9b59b6' },
];

/** How the grid is ordered. */
export type LibrarySort = 'custom' | 'newest' | 'name' | 'rating' | 'sharpness';

/** Which photos the grid shows. */
export interface LibraryFilter {
  /** Minimum star rating (0 = show all). */
  minRating: number;
  /** Restrict to picks, rejects, or all. */
  flag: 'all' | 'pick' | 'reject';
  /** Restrict to a colour label, 'none' (unlabelled), or 'all'. */
  label: string;
  /** Hide photos whose blur score is below `blurThreshold` (M6). */
  hideBlurry?: boolean;
  /** Blur-score cutoff for `hideBlurry` (defaults to `DEFAULT_BLUR_THRESHOLD`). */
  blurThreshold?: number;
}

/** A proposed flag change for one photo from the auto-cull first pass. */
export interface CullProposal {
  id: string;
  flag: 'pick' | 'reject';
  /** Why it was proposed, for a summary/undo message. */
  reason: 'blurry' | 'duplicate' | 'best-of-group' | 'closed-eyes';
}

/**
 * A heuristic first-pass cull (Aftershoot-style "AI Automated Culling", but
 * on-device and rule-based): within each near-duplicate group keep the sharpest
 * as a pick and reject the rest, and reject any photo whose blur score is below
 * `blurThreshold`. Only photos that have been analysed (have a blur score) are
 * touched, and already-flagged photos are left alone so a re-run is safe. Pure.
 */
export function proposeCull(
  photos: readonly LibraryPhoto[],
  options: { blurThreshold?: number; maxDistance?: number } = {},
): CullProposal[] {
  const blurThreshold = options.blurThreshold ?? DEFAULT_BLUR_THRESHOLD;
  const maxDistance = options.maxDistance ?? DUPLICATE_MAX_DISTANCE;
  const byId = new Map(photos.map((p) => [p.id, p]));
  const proposals: CullProposal[] = [];
  const decided = new Set<string>();

  // 1. Duplicate groups: keep the sharpest, reject the others.
  for (const group of groupDuplicates(photos, maxDistance)) {
    const members = group
      .map((id) => byId.get(id))
      .filter((p): p is LibraryPhoto => p !== undefined);
    if (members.length < 2) continue;
    // Best-of-group prefers open eyes + a smile, then sharpness (keeperScore).
    const best = members.reduce((a, b) =>
      keeperScore(a.blurScore, a.faces) >= keeperScore(b.blurScore, b.faces) ? a : b,
    );
    for (const photo of members) {
      decided.add(photo.id);
      if (photo.flag !== undefined) continue; // respect an existing decision
      if (photo.id === best.id) {
        proposals.push({ id: photo.id, flag: 'pick', reason: 'best-of-group' });
      } else {
        proposals.push({ id: photo.id, flag: 'reject', reason: 'duplicate' });
      }
    }
  }

  // 2. Singletons: reject closed-eye shots, then blurry ones below the threshold.
  for (const photo of photos) {
    if (decided.has(photo.id) || photo.flag !== undefined) continue;
    if (hasClosedEyes(photo.faces)) {
      proposals.push({ id: photo.id, flag: 'reject', reason: 'closed-eyes' });
    } else if (photo.blurScore !== undefined && photo.blurScore < blurThreshold) {
      proposals.push({ id: photo.id, flag: 'reject', reason: 'blurry' });
    }
  }

  return proposals;
}

/** A photo counts as "reviewed" for culling once it has a flag or any rating. */
export function isReviewed(photo: LibraryPhoto): boolean {
  return photo.flag !== undefined || (photo.rating ?? 0) > 0;
}

/**
 * The index of the next unreviewed photo after `from` (exclusive), for the cull
 * workflow's "jump to next to review". Returns -1 when none remain. Does not wrap.
 */
export function nextUnreviewedIndex(photos: readonly LibraryPhoto[], from: number): number {
  for (let i = from + 1; i < photos.length; i++) {
    const photo = photos[i];
    if (photo && !isReviewed(photo)) return i;
  }
  return -1;
}

/** Applies the filter then the sort to `photos`, returning a new array (pure). */
export function visiblePhotos(
  photos: readonly LibraryPhoto[],
  filter: LibraryFilter,
  sort: LibrarySort,
): LibraryPhoto[] {
  const filtered = photos.filter((p) => {
    if ((p.rating ?? 0) < filter.minRating) return false;
    if (filter.flag !== 'all' && p.flag !== filter.flag) return false;
    if (filter.label === 'none' && p.label) return false;
    if (filter.label !== 'all' && filter.label !== 'none' && p.label !== filter.label) return false;
    // Only hide photos we have actually scored (absent = not analysed yet).
    if (
      filter.hideBlurry &&
      p.blurScore !== undefined &&
      p.blurScore < (filter.blurThreshold ?? DEFAULT_BLUR_THRESHOLD)
    )
      return false;
    return true;
  });
  const sorted = [...filtered];
  if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'rating') sorted.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else if (sort === 'sharpness') sorted.sort((a, b) => (b.blurScore ?? 0) - (a.blurScore ?? 0));
  else if (sort === 'custom')
    sorted.sort(
      (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || a.name.localeCompare(b.name),
    );
  else sorted.sort((a, b) => b.updatedAt - a.updatedAt); // newest
  return sorted;
}

/** Returns `ids` with `dragged` moved into `target`'s slot (drop-on-tile semantics). */
/** dataTransfer type used when dragging a photo to reorder it. */
export const PHOTO_DRAG_TYPE = 'application/x-lumina-photo';

export function moveId(ids: readonly string[], dragged: string, target: string): string[] {
  const rest = ids.filter((id) => id !== dragged);
  const after = ids.indexOf(dragged) < ids.indexOf(target) ? 1 : 0;
  rest.splice(rest.indexOf(target) + after, 0, dragged);
  return rest;
}

/** Applies an attribute patch to a grid entry, clearing keys set to undefined. */
function applyPatch(photo: LibraryPhoto, patch: PhotoAttributes): LibraryPhoto {
  const next = { ...photo, ...patch };
  if ('rating' in patch && patch.rating === undefined) delete next.rating;
  if ('flag' in patch && patch.flag === undefined) delete next.flag;
  if ('label' in patch && patch.label === undefined) delete next.label;
  return next;
}

interface LibraryState {
  photos: LibraryPhoto[];
  deletedPhotos: LibraryPhoto[];
  /** `{done,total}` while importing, else null. */
  progress: { done: number; total: number } | null;
  sort: LibrarySort;
  filter: LibraryFilter;
  /** Re-reads the catalogue from IndexedDB. */
  refresh: () => Promise<void>;
  /** Imports files (dedup + persist), tracking progress, then refreshes the list. */
  importFiles: (files: readonly File[], folder?: string) => Promise<ImportResult>;
  /** Folder shown in grid + filmstrip: null = all, '' = loose files. */
  activeFolder: string | null;
  setActiveFolder: (folder: string | null) => void;
  /** Selected photo ids, shared by the grid and the filmstrip. */
  selectedIds: ReadonlySet<string>;
  setSelectedIds: (
    next: ReadonlySet<string> | ((prev: ReadonlySet<string>) => ReadonlySet<string>),
  ) => void;
  /** Sets rating/flag/label on a photo (persisted + reflected locally). */
  setAttributes: (id: string, patch: PhotoAttributes) => void;
  setSort: (sort: LibrarySort) => void;
  /** Moves `draggedId` to `targetId`'s slot within `visibleIds` and switches to custom sort. */
  reorder: (draggedId: string, targetId: string, visibleIds: readonly string[]) => void;
  setFilter: (patch: Partial<LibraryFilter>) => void;
  /** Runs the heuristic first-pass cull and applies the flags. Returns the count. */
  applyCull: () => number;
  /** Detects faces (closed eyes / smiles) across the library, tracked as a job. */
  analyzeFaces: () => Promise<void>;
  /** Soft-deletes photos (moves to Recently Deleted). */
  deletePhotos: (ids: string[], files?: FileSystemFileHandle[]) => Promise<void>;
  /** Restores photos from Recently Deleted back to the main library. */
  restorePhotos: (ids: string[]) => Promise<void>;
  /** Permanently deletes photos from Recently Deleted (removes from IndexedDB). */
  permanentlyDeletePhotos: (ids: string[]) => Promise<void>;
  /** Creates a virtual copy of a photo: same blob, independent edit state. */
  createVirtualCopy: (id: string) => Promise<string | null>;
}

export const useLibraryStore = create<LibraryState>()((set, get) => ({
  photos: [],
  deletedPhotos: [],
  progress: null,
  sort: 'newest',
  filter: {
    minRating: 0,
    flag: 'all',
    label: 'all',
    hideBlurry: false,
    blurThreshold: DEFAULT_BLUR_THRESHOLD,
  },
  refresh: async () => {
    const [records, deleted] = await Promise.all([getAllPhotos(), getDeletedPhotos()]);
    const toGrid = (r: Awaited<ReturnType<typeof getAllPhotos>>[number]) => ({
      id: r.id,
      name: r.name,
      updatedAt: r.updatedAt,
      rating: r.rating,
      flag: r.flag,
      folder: r.folder,
      order: r.order,
      label: r.label,
      blurScore: r.blurScore,
      dHash: r.dHash,
      format: r.format,
      faces: r.faces,
    });
    set({ photos: records.map(toGrid), deletedPhotos: deleted.map(toGrid) });
  },
  setAttributes: (id, patch) => {
    set((state) => ({
      photos: state.photos.map((p) => (p.id === id ? applyPatch(p, patch) : p)),
    }));
    void setPhotoAttributes(id, patch);
  },
  setSort: (sort) => set({ sort }),
  reorder: (draggedId, targetId, visibleIds) => {
    if (draggedId === targetId) return;
    const ids = moveId(visibleIds, draggedId, targetId);
    const order = new Map(ids.map((id, i) => [id, i]));
    set((state) => ({
      sort: 'custom',
      photos: state.photos.map((p) => (order.has(p.id) ? { ...p, order: order.get(p.id) } : p)),
    }));
    void setPhotoOrder(ids);
  },
  setFilter: (patch) => set((state) => ({ filter: { ...state.filter, ...patch } })),
  applyCull: () => {
    const { photos, filter } = get();
    const proposals = proposeCull(photos, {
      blurThreshold: filter.blurThreshold,
      maxDistance: DUPLICATE_MAX_DISTANCE,
    });
    for (const { id, flag } of proposals) get().setAttributes(id, { flag });
    return proposals.length;
  },
  analyzeFaces: async () => {
    const ids = get().photos.map((p) => p.id);
    if (ids.length === 0) return;
    const jobs = useJobStore.getState();
    const jobId = jobs.start({ kind: 'ai', label: 'Analysing faces' });
    try {
      await loadFaceModel(); // Fail once, visibly, rather than skipping every photo.
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i]!;
        const blob = await getBlob(id);
        if (blob) {
          try {
            const faces: FaceSummary = await detectFaceSummary(blob, fileNameFromId(id));
            await setPhotoFaces(id, faces);
          } catch {
            // Skip a photo the detector chokes on; keep going.
          }
        }
        jobs.update(jobId, { progress: (i + 1) / ids.length });
      }
      await get().refresh();
      jobs.finish(jobId, 'done');
    } catch (error) {
      jobs.finish(jobId, 'error', error instanceof Error ? error.message : 'Face analysis failed.');
    }
  },
  activeFolder: null,
  setActiveFolder: (activeFolder) => set({ activeFolder }),
  selectedIds: new Set(),
  setSelectedIds: (next) =>
    set((state) => ({ selectedIds: typeof next === 'function' ? next(state.selectedIds) : next })),
  importFiles: async (files, folder) => {
    set({ progress: { done: 0, total: files.length } });
    const jobs = useJobStore.getState();
    const jobId = jobs.start({ kind: 'import', label: `Importing ${files.length} photos` });
    try {
      const result = await runImport(
        files,
        (done, total) => {
          set({ progress: { done, total } });
          jobs.update(jobId, { progress: total > 0 ? done / total : 0 });
        },
        folder,
      );
      jobs.finish(jobId, 'done');
      return result;
    } catch (error) {
      jobs.finish(jobId, 'error', error instanceof Error ? error.message : 'Import failed.');
      throw error;
    } finally {
      set({ progress: null });
      await get().refresh(); // Also after a failure: some photos may have made it in.
    }
  },
  deletePhotos: async (ids) => {
    await Promise.all(ids.map((id) => softDeletePhotoRecord(id)));
    set((state) => ({
      photos: state.photos.filter((p) => !ids.includes(p.id)),
    }));
    await get().refresh();
  },
  restorePhotos: async (ids) => {
    await Promise.all(ids.map((id) => restorePhotoRecord(id)));
    await get().refresh();
  },
  permanentlyDeletePhotos: async (ids) => {
    await Promise.all(ids.map((id) => deletePhotoRecord(id)));
    set((state) => ({ deletedPhotos: state.deletedPhotos.filter((p) => !ids.includes(p.id)) }));
  },
  createVirtualCopy: async (id) => {
    const [record, blob] = await Promise.all([getPhotoRecord(id), getBlob(id)]);
    if (!record || !blob) return null;
    const vcId = `${id}_vc_${Date.now()}`;
    const vcRecord = {
      ...record,
      id: vcId,
      name: record.name.replace(/(\.[^.]+)?$/, ' Copy$1'),
      updatedAt: Date.now(),
      versions: undefined,
    };
    await Promise.all([putPhotoRecord(vcRecord), putBlob(vcId, blob)]);
    await get().refresh();
    return vcId;
  },
}));
