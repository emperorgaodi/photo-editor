/**
 * Catalog-based sync via a user-controlled folder (Google Drive Desktop, Dropbox,
 * OneDrive, or any local folder). Writes a single `lumina-catalog.json` alongside
 * photos; the sync service of the user's choice handles distribution.
 *
 * Model: last-write-wins per photo by `updatedAt`. Blobs (original files) are NOT
 * synced — they are large and already live in the user's photo folder. Only the
 * edit records (params, curve, masks, metadata) travel via the catalog.
 */
import {
  getAllPhotos,
  getPhotoRecord,
  getSyncFolder,
  putPhotoRecord,
  type PhotoRecord,
} from './db';
import { migrate } from '@/edits/migrate';

// `queryPermission` / `requestPermission` are File System Access API extensions
// not yet in TypeScript's lib. Cast via this local helper to avoid `any` spreading.
function fsaHandle(handle: FileSystemDirectoryHandle | FileSystemFileHandle) {
  return handle as FileSystemDirectoryHandle & {
    queryPermission(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
    requestPermission(desc: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  };
}

const CATALOG_FILE = 'lumina-catalog.json';

export interface CatalogFile {
  version: 1;
  exportedAt: number;
  records: PhotoRecord[];
}

/** Last time we successfully wrote the catalog (epoch ms). */
let lastWriteAt = 0;

export function getLastSyncAt(): number {
  return lastWriteAt;
}

/**
 * Writes the full catalog (no blobs) to the designated sync folder.
 * Silent no-op when no sync folder is set or permission was revoked.
 * Returns whether the catalog was written, so a button can tell the user.
 */
export async function writeCatalog(): Promise<boolean> {
  const entry = await getSyncFolder();
  if (!entry) return false;
  const perm = await fsaHandle(entry.handle).queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted') return false;
  const records = (await getAllPhotos()).map(withoutPatches);
  const catalog: CatalogFile = { version: 1, exportedAt: Date.now(), records };
  try {
    const fileHandle = await entry.handle.getFileHandle(CATALOG_FILE, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(catalog));
    await writable.close();
    lastWriteAt = Date.now();
    return true;
  } catch {
    // Disk full, permission changed mid-write, etc. — silently skip.
    return false;
  }
}

/**
 * Reads the catalog from the sync folder and merges records newer than local.
 * Returns how many records were updated. Silent no-op when folder is unavailable.
 */
export async function readAndMergeCatalog(): Promise<{ merged: number }> {
  const entry = await getSyncFolder();
  if (!entry) return { merged: 0 };
  const perm = await fsaHandle(entry.handle).queryPermission({ mode: 'read' });
  if (perm !== 'granted') return { merged: 0 };
  let fileHandle: FileSystemFileHandle;
  try {
    fileHandle = await entry.handle.getFileHandle(CATALOG_FILE);
  } catch {
    return { merged: 0 }; // no catalog file yet on this device
  }
  try {
    const file = await fileHandle.getFile();
    const text = await file.text();
    const catalog: CatalogFile = JSON.parse(text);
    if (catalog.version !== 1 || !Array.isArray(catalog.records)) return { merged: 0 };
    return mergeCatalogRecords(catalog.records);
  } catch {
    return { merged: 0 };
  }
}

/** Fill patches are image blobs, which JSON cannot carry, so they stay on their own device. */
export function withoutPatches(record: PhotoRecord): PhotoRecord {
  return { ...record, edits: { ...record.edits, patches: [] } };
}

/** Merges incoming records, keeping the newer `updatedAt` for each photo. */
async function mergeCatalogRecords(incoming: PhotoRecord[]): Promise<{ merged: number }> {
  let merged = 0;
  for (const record of incoming) {
    try {
      migrate(record.edits); // validates the edit state; throws on corrupt data
    } catch {
      continue;
    }
    const existing = await getPhotoRecord(record.id);
    if (!existing || existing.updatedAt < record.updatedAt) {
      const patches = existing?.edits.patches ?? [];
      await putPhotoRecord({ ...record, edits: { ...record.edits, patches } });
      merged++;
    }
  }
  return { merged };
}

/**
 * Requests readwrite permission on the designated sync folder handle.
 * Must be called from a user gesture (e.g. a button click).
 * Returns whether permission was granted.
 */
export async function requestSyncPermission(): Promise<boolean> {
  const entry = await getSyncFolder();
  if (!entry) return false;
  const result = await fsaHandle(entry.handle).requestPermission({ mode: 'readwrite' });
  return result === 'granted';
}

/**
 * Checks the current permission state of the sync folder without prompting.
 * Returns 'granted' | 'prompt' | 'denied' | 'none' (no folder set).
 */
export async function syncFolderPermissionState(): Promise<PermissionState | 'none'> {
  const entry = await getSyncFolder();
  if (!entry) return 'none';
  return fsaHandle(entry.handle).queryPermission({ mode: 'readwrite' });
}
