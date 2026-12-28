/**
 * The local library database (ARCHITECTURE §8): per-photo edits and the original
 * bytes, in IndexedDB via `idb`. This is what makes edits per-photo and lets a
 * reloaded tab restore the last photo with its adjustments intact.
 *
 * Two stores:
 * - `photos` — one record per photo (metadata + `EditState` + `updatedAt`), keyed
 *   by a stable id derived from name/size/lastModified (the same identity M6 uses
 *   for duplicate detection).
 * - `blobs` — the original file bytes, keyed by the same id, so the photo can be
 *   re-decoded after a reload without asking the user to pick it again.
 *
 * Framework-free (ARCHITECTURE §1): no React, no stores. The app layer wires this
 * to `editStore`/`photoStore`.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { EditState } from '@/edits/migrate';
import type { Version } from '@/edits/versions';
import type { FaceSummary } from '@/edits/faceAnalysis';
import { ANALYSIS_KINDS, type AnalysisKind, type AnalysisMap } from '@/edits/analysis';

const DB_NAME = 'photo-editor';
const DB_VERSION = 4;

/** One catalogued photo: identity, metadata and its stored edits. */
export interface PhotoRecord {
  /** Stable id from name/size/lastModified. */
  id: string;
  name: string;
  /** Name of the folder it was imported from; absent for loose files. */
  folder?: string;
  /** Position in the user's custom (drag-arranged) order; absent until first reorder. */
  order?: number;
  size: number;
  /** File `lastModified`, epoch ms. */
  lastModified: number;
  /** The persisted edits (validated on load via `migrate`). */
  edits: EditState;
  /** Named snapshots (idx56). Optional so records written before it stay valid. */
  versions?: Version[];
  /** Star rating 0–5 (M6). Optional; absent = unrated. */
  rating?: number;
  /** Cull flag (M6): 'pick', 'reject' or absent/undefined for neither. */
  flag?: 'pick' | 'reject';
  /** Colour label (M6): a label name like 'red', or absent. */
  label?: string;
  /** Blur score (M6): variance of Laplacian on the thumbnail. Lower = blurrier. */
  blurScore?: number;
  /** Perceptual hash (M6): 16-char hex dHash of the thumbnail, for de-duplication. */
  dHash?: string;
  /** Detected format label (M6), e.g. 'JPEG' / 'TIFF' / 'HEIC', for the grid badge. */
  format?: string;
  /** Face cull signals (M6): face count, least-open eye, best smile. */
  faces?: FaceSummary;
  /** When these edits were last written, epoch ms. Newest is the one to restore. */
  updatedAt: number;
  /** When this photo was soft-deleted, epoch ms. Absent = not deleted. */
  deletedAt?: number;
}

/** The import-time analysis stored on a photo (M6). */
export type PhotoAnalysis = Pick<PhotoRecord, 'blurScore' | 'dHash'>;

/** The library-organising attributes a user sets on a photo (M6). */
export type PhotoAttributes = Pick<PhotoRecord, 'rating' | 'flag' | 'label'>;

/** A directory the user has asked Lumina to watch for new photos (#139). */
export interface WatchedFolder {
  id: string;
  handle: FileSystemDirectoryHandle;
  /** Display name shown in the UI (handle.name at registration time). */
  name: string;
  /** When true, this folder also receives the catalog JSON for cross-device sync. */
  isSyncFolder?: boolean;
}

// Analysis maps are local only (masks reference them by kind) and can always be recomputed.
export type { AnalysisKind, AnalysisMap };

const analysisKey = (photoId: string, kind: AnalysisKind) => `${photoId}::${kind}`;

interface LibrarySchema extends DBSchema {
  analysisMaps: {
    key: string;
    value: AnalysisMap;
  };
  photos: {
    key: string;
    value: PhotoRecord;
    indexes: { updatedAt: number };
  };
  blobs: {
    key: string;
    /** Raw bytes where the browser cannot store a Blob, see {@link putBlob}. */
    value: Blob | { rawBytes: ArrayBuffer; type: string };
  };
  watchedFolders: {
    key: string;
    value: WatchedFolder;
  };
}

/** A stable id for a photo — matches M6's (name, size, lastModified) duplicate key. */
export function photoIdFor(file: File): string {
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

/** The file name inside an id from `photoIdFor`. */
export function fileNameFromId(id: string): string {
  return id.split('\u0000')[0] ?? '';
}

let dbPromise: Promise<IDBPDatabase<LibrarySchema>> | null = null;

function openLibraryDb(): Promise<IDBPDatabase<LibrarySchema>> {
  if (dbPromise) return dbPromise;
  const opening = openDB<LibrarySchema>(DB_NAME, DB_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        const photos = db.createObjectStore('photos', { keyPath: 'id' });
        photos.createIndex('updatedAt', 'updatedAt');
        db.createObjectStore('blobs');
      }
      // v2: added deletedAt field — no schema change needed, existing records are treated as not deleted
      if (oldVersion < 3) {
        db.createObjectStore('watchedFolders', { keyPath: 'id' });
      }
      // v4: per-photo analysis maps (subject/sky/depth) for image-driven masks.
      if (oldVersion < 4) {
        db.createObjectStore('analysisMaps');
      }
    },
    // Another tab is opening a newer version: let go so its upgrade can run.
    blocking() {
      dbPromise = null;
      void opening.then((db) => db.close());
    },
    terminated() {
      dbPromise = null;
    },
  });
  dbPromise = opening;
  // Do not cache a failure: storage can be busy for a moment, and the next call may work.
  opening.catch(() => {
    if (dbPromise === opening) dbPromise = null;
  });
  return opening;
}

/** Writes (or replaces) a photo's record. */
export async function putPhotoRecord(record: PhotoRecord): Promise<void> {
  const db = await openLibraryDb();
  await db.put('photos', record);
}

/**
 * Replaces a photo's record with `change(record)`; no-op if it was never catalogued.
 * The read and write share one transaction, so two changes made at the same moment
 * (an autosave and a star rating, say) cannot undo each other.
 */
export async function updatePhotoRecord(
  id: string,
  change: (record: PhotoRecord) => PhotoRecord,
): Promise<void> {
  const db = await openLibraryDb();
  const tx = db.transaction('photos', 'readwrite');
  const record = await tx.store.get(id);
  if (record) await tx.store.put(change(record));
  await tx.done;
}

/** Reads a photo's record, or `undefined` if it was never catalogued. */
export async function getPhotoRecord(id: string): Promise<PhotoRecord | undefined> {
  const db = await openLibraryDb();
  return db.get('photos', id);
}

/** Stores the original file bytes for later re-decode. */
export async function putBlob(id: string, blob: Blob): Promise<void> {
  const db = await openLibraryDb();
  try {
    await db.put('blobs', blob, id);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') throw error;
    // Safari's private windows refuse to store a Blob but accept the same bytes.
    await db.put('blobs', { rawBytes: await blob.arrayBuffer(), type: blob.type }, id);
  }
}

/** Reads the stored original bytes, or `undefined` if none were kept. */
export async function getBlob(id: string): Promise<Blob | undefined> {
  const db = await openLibraryDb();
  const stored = await db.get('blobs', id);
  return stored && 'rawBytes' in stored
    ? new Blob([stored.rawBytes], { type: stored.type })
    : stored;
}

/**
 * Replaces a photo's named versions. No-op if the photo was never catalogued (it always is by the time versions are saved).
 */
export async function saveVersions(id: string, versions: Version[]): Promise<void> {
  await updatePhotoRecord(id, (record) => ({ ...record, versions }));
}

/**
 * Merges rating/flag/label onto a photo's record (M6). A field set to `undefined`
 * in `patch` clears it. No-op if the photo was never catalogued. Does not touch
 * `updatedAt` — organising a photo is not an edit.
 */
export async function setPhotoAttributes(id: string, patch: PhotoAttributes): Promise<void> {
  await updatePhotoRecord(id, (record) => {
    const next: PhotoRecord = { ...record, ...patch };
    for (const key of ['rating', 'flag', 'label'] as const) {
      if (next[key] === undefined) delete next[key];
    }
    return next;
  });
}

/** Persists a custom order: each id's index in `ids` becomes its `order`. */
export async function setPhotoOrder(ids: readonly string[]): Promise<void> {
  const db = await openLibraryDb();
  const tx = db.transaction('photos', 'readwrite');
  await Promise.all(
    ids.map(async (id, order) => {
      const record = await tx.store.get(id);
      if (record) await tx.store.put({ ...record, order });
    }),
  );
  await tx.done;
}

/**
 * Merges import-time analysis (blur score, dHash) onto a photo's record (M6).
 * No-op if the photo was never catalogued. Leaves `updatedAt` alone — analysis is
 * not an edit.
 */
export async function setPhotoAnalysis(id: string, analysis: PhotoAnalysis): Promise<void> {
  await updatePhotoRecord(id, (record) => ({ ...record, ...analysis }));
}

/** Stores the face cull summary on a photo (M6). No-op if uncatalogued. */
export async function setPhotoFaces(id: string, faces: FaceSummary): Promise<void> {
  await updatePhotoRecord(id, (record) => ({ ...record, faces }));
}

/** Soft-deletes a photo by stamping `deletedAt` — it moves to Recently Deleted. */
export async function softDeletePhotoRecord(id: string): Promise<void> {
  await updatePhotoRecord(id, (record) => ({ ...record, deletedAt: Date.now() }));
}

/** Clears `deletedAt`, restoring a photo to the main library. */
export async function restorePhotoRecord(id: string): Promise<void> {
  await updatePhotoRecord(id, (record) => {
    const next = { ...record };
    delete next.deletedAt;
    return next;
  });
}

/** Key of a photo's cached thumbnail in the `blobs` store. */
export const thumbnailKey = (id: string): string => `thumb:${id}`;

/** Key of a photo's cached loupe preview in the `blobs` store. */
export const previewKey = (id: string): string => `preview:${id}`;

/** Removes a photo and everything stored for it from the database (permanent). */
export async function deletePhotoRecord(id: string): Promise<void> {
  const db = await openLibraryDb();
  const tx = db.transaction(['photos', 'blobs', 'analysisMaps'], 'readwrite');
  await Promise.all([
    tx.objectStore('photos').delete(id),
    ...[id, thumbnailKey(id), previewKey(id)].map((key) => tx.objectStore('blobs').delete(key)),
    ...ANALYSIS_KINDS.map((kind) => tx.objectStore('analysisMaps').delete(analysisKey(id, kind))),
  ]);
  await tx.done;
}

/** Stores (or replaces) a photo's analysis map of one kind. */
export async function putAnalysisMap(
  photoId: string,
  kind: AnalysisKind,
  map: AnalysisMap,
): Promise<void> {
  const db = await openLibraryDb();
  await db.put('analysisMaps', map, analysisKey(photoId, kind));
}

/** Reads a photo's analysis map of one kind, or `undefined` if it was never computed. */
export async function getAnalysisMap(
  photoId: string,
  kind: AnalysisKind,
): Promise<AnalysisMap | undefined> {
  const db = await openLibraryDb();
  return db.get('analysisMaps', analysisKey(photoId, kind));
}

/** Deletes every analysis map a photo has. */
export async function deleteAnalysisMaps(photoId: string): Promise<void> {
  const db = await openLibraryDb();
  const tx = db.transaction('analysisMaps', 'readwrite');
  await Promise.all(ANALYSIS_KINDS.map((kind) => tx.store.delete(analysisKey(photoId, kind))));
  await tx.done;
}

/** Every catalogued photo, most recently edited first (for the library grid). */
export async function getAllPhotos(): Promise<PhotoRecord[]> {
  const db = await openLibraryDb();
  const records = await db.getAllFromIndex('photos', 'updatedAt');
  return records.reverse().filter((r) => !r.deletedAt);
}

/** Photos that have been soft-deleted, most recently deleted first. */
export async function getDeletedPhotos(): Promise<PhotoRecord[]> {
  const db = await openLibraryDb();
  const records = await db.getAllFromIndex('photos', 'updatedAt');
  return records.filter((r) => r.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

/** The most recently edited photo that is not deleted, or `undefined` if there is none. */
export async function getMostRecentPhoto(): Promise<PhotoRecord | undefined> {
  const db = await openLibraryDb();
  let cursor = await db.transaction('photos').store.index('updatedAt').openCursor(null, 'prev');
  while (cursor?.value.deletedAt) cursor = await cursor.continue();
  return cursor?.value;
}

/** How full local storage is, for the quota warning. */
export interface StoragePressure {
  usage: number;
  quota: number;
  /** usage / quota in 0..1, or 0 when the quota is unknown. */
  ratio: number;
  /** True once usage passes `WARN_AT_RATIO` of the quota. */
  isNearLimit: boolean;
}

/** Warn the user once storage passes this fraction of the quota. */
export const WARN_AT_RATIO = 0.8;

/**
 * Estimates how full persistent storage is. Returns all-zero when the browser
 * does not expose `navigator.storage.estimate` (so callers never special-case it).
 */
export async function checkStoragePressure(): Promise<StoragePressure> {
  const estimate = await navigator.storage?.estimate?.();
  const usage = estimate?.usage ?? 0;
  const quota = estimate?.quota ?? 0;
  const ratio = quota > 0 ? usage / quota : 0;
  return { usage, quota, ratio, isNearLimit: ratio >= WARN_AT_RATIO };
}

// ── Watched Folders (#139) ────────────────────────────────────────────────

/** Registers a directory handle so it is rescanned on app focus. */
export async function addWatchedFolder(handle: FileSystemDirectoryHandle): Promise<WatchedFolder> {
  const db = await openLibraryDb();
  const entry: WatchedFolder = { id: crypto.randomUUID(), handle, name: handle.name };
  await db.put('watchedFolders', entry);
  return entry;
}

/** Returns all registered watched folders. */
export async function getWatchedFolders(): Promise<WatchedFolder[]> {
  const db = await openLibraryDb();
  return db.getAll('watchedFolders');
}

/** Unregisters a watched folder. */
export async function removeWatchedFolder(id: string): Promise<void> {
  const db = await openLibraryDb();
  await db.delete('watchedFolders', id);
}

/** Returns the folder designated as the sync folder, or undefined. */
export async function getSyncFolder(): Promise<WatchedFolder | undefined> {
  const db = await openLibraryDb();
  const all = await db.getAll('watchedFolders');
  return all.find((f) => f.isSyncFolder);
}

/** Designates `id` as the sync folder (clears any previous designation). */
export async function setSyncFolder(id: string): Promise<void> {
  const db = await openLibraryDb();
  const all = await db.getAll('watchedFolders');
  const tx = db.transaction('watchedFolders', 'readwrite');
  for (const folder of all) {
    const updated: WatchedFolder = { ...folder, isSyncFolder: folder.id === id || undefined };
    if (folder.isSyncFolder !== updated.isSyncFolder) await tx.store.put(updated);
  }
  await tx.done;
}

/** Clears the sync folder designation without removing the watched folder. */
export async function clearSyncFolder(): Promise<void> {
  const db = await openLibraryDb();
  const entry = await getSyncFolder();
  if (!entry) return;
  await db.put('watchedFolders', { ...entry, isSyncFolder: undefined });
}

/** Closes and forgets the connection. For tests that reset the database. */
export async function resetLibraryDb(): Promise<void> {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
}
