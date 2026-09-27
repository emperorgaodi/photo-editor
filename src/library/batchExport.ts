/**
 * Batch export (M6): render a set of catalogued photos at full resolution with
 * their saved edits and bundle them into a single ZIP. Photos are processed
 * sequentially on one throwaway offscreen renderer, so GPU memory stays bounded
 * regardless of how many are exported. Cancellable via an AbortSignal.
 *
 * ponytail: session-only LUTs are not applied (they live in `lutStore`, not the
 * persisted edit state) — a documented limit until LUTs persist per photo. Saving
 * straight into a picked directory (File System Access) is a follow-up; the ZIP is
 * the portable fallback the issue calls for.
 */
import JSZip from 'jszip';
import { migrate } from '@/edits/migrate';
import { Renderer } from '@/engine/renderer';
import { encodeImage, exportFileName, type ExportOptions } from '@/io/export';
import { getBlob, getPhotoRecord } from '@/library/db';
import { composeSource } from '@/app/patchCompositor';

/** Progress for a running batch export. */
export interface BatchProgress {
  done: number;
  total: number;
}

const EXPORT_OPTIONS: ExportOptions = { format: 'jpeg', quality: 0.92 };

/** Downscales a bitmap to fit the GPU's texture limit, or returns it unchanged. */
async function fitToGpu(bitmap: ImageBitmap, maxEdge: number): Promise<ImageBitmap> {
  if (bitmap.width <= maxEdge && bitmap.height <= maxEdge) return bitmap;
  const scale = Math.min(maxEdge / bitmap.width, maxEdge / bitmap.height);
  const resized = await createImageBitmap(bitmap, {
    resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
    resizeHeight: Math.max(1, Math.round(bitmap.height * scale)),
    resizeQuality: 'high',
  });
  bitmap.close();
  return resized;
}

/** Ensures a unique name within the zip by appending `-N` on collisions. */
function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let seq = 2;
  let candidate = `${base}-${seq}${ext}`;
  while (used.has(candidate)) {
    seq += 1;
    candidate = `${base}-${seq}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

/**
 * Renders every photo in `ids` with its saved edits and returns a ZIP blob.
 * Reports progress after each photo. Skips ids whose blob or record is missing.
 * Rejects with an `AbortError` if `signal` aborts between photos.
 */
export async function exportPhotosToZip(
  ids: readonly string[],
  onProgress: (progress: BatchProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const renderer = new Renderer(canvas);
  const zip = new JSZip();
  const total = ids.length;
  const usedNames = new Set<string>();
  try {
    const maxEdge = renderer.capabilities?.maxTextureSize ?? 4096;
    let done = 0;
    for (const id of ids) {
      if (signal?.aborted) throw new DOMException('Batch export cancelled.', 'AbortError');
      const [record, blob] = await Promise.all([getPhotoRecord(id), getBlob(id)]);
      if (record && blob) {
        const fitted = await fitToGpu(await createImageBitmap(blob), maxEdge);
        const state = migrate(record.edits);
        // Bake content-aware-fill patches onto the source, matching the editor.
        const bitmap = await composeSource(fitted, state.patches);
        try {
          renderer.setImage(id, bitmap);
          const image = renderer.readImage(
            state.global,
            state.geometry,
            state.curve,
            null,
            state.locals,
            state.retouch,
          );
          const jpeg = await encodeImage(image, EXPORT_OPTIONS);
          zip.file(uniqueName(exportFileName(record.name, 'jpeg'), usedNames), jpeg);
        } finally {
          if (bitmap !== fitted) bitmap.close();
          fitted.close();
        }
      }
      done += 1;
      onProgress({ done, total });
    }
    return await zip.generateAsync({ type: 'blob' });
  } finally {
    renderer.dispose();
  }
}
