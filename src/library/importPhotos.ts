/**
 * Multi-file import (M6): catalogue N files into the IndexedDB library. Each new
 * file's bytes are stored plus a default-edits record, so it appears in the grid
 * and opens later with its own per-photo edits. Duplicates (same name, size and
 * lastModified) are skipped, so re-importing a folder is idempotent.
 *
 * ponytail: files are catalogued without decoding — decode-in-worker-pool belongs
 * with thumbnail generation (next M6 issue), which needs the pixels anyway. Import
 * validation therefore happens lazily, when a photo is first opened.
 */
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { toEditState } from '@/edits/migrate';
import { createDefaultEdits } from '@/edits/ranges';
import {
  getBlob,
  getPhotoRecord,
  photoIdFor,
  putBlob,
  putPhotoRecord,
  restorePhotoRecord,
  updatePhotoRecord,
} from '@/library/db';
import { detectFormatLabel, FORMAT_SNIFF_BYTES, isRawFileName } from '@/io/imageFormat';

/** Outcome of an import run. */
export interface ImportResult {
  imported: number;
  skipped: number;
}

/** Progress callback: `done` of `total` files processed. */
export type ImportProgress = (done: number, total: number) => void;

/** True for a file we will try to catalogue (an image by MIME type or extension). */
export function looksLikeImage(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  if (isRawFileName(file.name)) return true;
  return /\.(jpe?g|png|webp|gif|bmp|tiff?|avif|heic|heif|jxl|psd)$/i.test(file.name);
}

/** Sniffs a file's format label from its leading bytes, or undefined if unknown. */
async function sniffFormat(file: File): Promise<string | undefined> {
  try {
    const header = new Uint8Array(await file.slice(0, FORMAT_SNIFF_BYTES).arrayBuffer());
    return detectFormatLabel(header, file.name) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The default edit state for a freshly imported photo. */
function defaultEdits() {
  return toEditState(createDefaultEdits(false), IDENTITY_GEOMETRY, defaultChannelCurves());
}

/**
 * Catalogues `files`, skipping duplicates and non-images. Reports progress after
 * each file. Returns how many were imported vs skipped.
 */
export async function importFiles(
  files: readonly File[],
  onProgress?: ImportProgress,
  folder?: string,
): Promise<ImportResult> {
  let imported = 0;
  let skipped = 0;
  const total = files.length;
  for (let i = 0; i < total; i++) {
    const file = files[i]!;
    if (!looksLikeImage(file)) {
      skipped++;
      onProgress?.(i + 1, total);
      continue;
    }
    const id = photoIdFor(file);
    const existing = await getPhotoRecord(id);
    if (existing) {
      // Already catalogued: don't re-import the blob, but backfill the folder tag
      // when this import supplies one the record is missing (or a different one).
      // Lets a re-import via "Import folder" group photos that were first added
      // without a folder.
      if (folder !== undefined && existing.folder !== folder) {
        await updatePhotoRecord(id, (record) => ({ ...record, folder, updatedAt: Date.now() }));
      }
      // Importing a deleted photo brings it back, and one that only arrived through
      // sync (its edits without its file) gets the file it was missing.
      const isFileMissing = !(await getBlob(id));
      if (isFileMissing) await putBlob(id, file);
      if (existing.deletedAt) await restorePhotoRecord(id);
      if (isFileMissing || existing.deletedAt) imported++;
      else skipped++;
      onProgress?.(i + 1, total);
      continue;
    }
    await putBlob(id, file);
    await putPhotoRecord({
      id,
      name: file.name,
      folder,
      size: file.size,
      lastModified: file.lastModified,
      edits: defaultEdits(),
      format: await sniffFormat(file),
      updatedAt: Date.now(),
    });
    imported++;
    onProgress?.(i + 1, total);
  }
  return { imported, skipped };
}
