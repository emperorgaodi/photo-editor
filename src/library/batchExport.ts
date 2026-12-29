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
import { withoutSections } from '@/edits/sections';
import { Renderer } from '@/engine/renderer';
import { encodeImage, exportFileName, type ExportOptions } from '@/io/export';
import { decodeInBackground } from '@/io/decoder';
import { fileNameFromId, getBlob, getPhotoRecord, type PhotoRecord } from '@/library/db';
import { composeSource } from '@/app/patchCompositor';
import { useUiStore } from '@/store/uiStore';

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

/** Renders one photo at full size with its saved edits. */
async function renderToJpeg(
  renderer: Renderer,
  record: PhotoRecord,
  blob: Blob,
  maxEdge: number,
): Promise<Blob> {
  const state = migrate(record.edits);
  // The switches apply to every photo in the editor, not only the open one.
  const { params, curve, locals, redEye } = withoutSections(
    { ...state, params: state.global },
    useUiStore.getState().disabledSections,
  );
  const decoded = await decodeInBackground(blob, record.name, state.global.demosaicQual);
  const fitted = await fitToGpu(decoded, maxEdge);
  // Bake content-aware-fill patches onto the source, matching the editor.
  const bitmap = await composeSource(fitted, state.patches);
  try {
    renderer.setImage(record.id, bitmap);
    const image = renderer.readImage(
      params,
      state.geometry,
      curve,
      null,
      locals,
      state.retouch,
      redEye,
    );
    return await encodeImage(image, EXPORT_OPTIONS);
  } finally {
    if (bitmap !== fitted) bitmap.close();
    fitted.close();
  }
}

/**
 * Renders every photo in `ids` with its saved edits and returns a ZIP blob.
 * Reports progress after each photo. A photo that cannot be exported is left out and
 * named in `failed`, so one bad file does not cost the user the other hundred.
 * Rejects with an `AbortError` if `signal` aborts between photos.
 */
export async function exportPhotosToZip(
  ids: readonly string[],
  onProgress: (progress: BatchProgress) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; failed: string[] }> {
  const canvas = document.createElement('canvas');
  const renderer = new Renderer(canvas);
  const zip = new JSZip();
  const total = ids.length;
  const usedNames = new Set<string>();
  const failed: string[] = [];
  try {
    const maxEdge = renderer.capabilities?.maxTextureSize ?? 4096;
    let done = 0;
    for (const id of ids) {
      if (signal?.aborted) throw new DOMException('Batch export cancelled.', 'AbortError');
      const [record, blob] = await Promise.all([getPhotoRecord(id), getBlob(id)]);
      try {
        if (!record || !blob) throw new Error('The original file is missing.');
        const jpeg = await renderToJpeg(renderer, record, blob, maxEdge);
        zip.file(uniqueName(exportFileName(record.name, 'jpeg'), usedNames), jpeg);
      } catch (error) {
        const name = record?.name ?? fileNameFromId(id);
        console.warn(`Could not export "${name}": ${String(error)}`);
        failed.push(name);
      }
      done += 1;
      onProgress({ done, total });
    }
    if (failed.length === total) throw new Error('None of the photos could be exported.');
    return { blob: await zip.generateAsync({ type: 'blob' }), failed };
  } finally {
    renderer.dispose();
    // Browsers allow few GPU contexts; give this one back now, not at garbage collection.
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
