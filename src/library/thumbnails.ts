/**
 * Thumbnail generation and cache (M6). Each library photo gets a small JPEG
 * thumbnail, cached in the `blobs` store under a `thumb:` key so it is generated
 * once and survives reloads. The heavy decode runs off the main thread inside
 * `createImageBitmap`, so no explicit worker is needed (ponytail: a dedicated
 * worker pool is the upgrade only if decoding ever blocks visibly).
 */
import { getBlob, putBlob } from '@/library/db';

/** Long-edge size of a generated thumbnail, in CSS-ish px (retina-friendly). */
export const THUMBNAIL_LONG_EDGE = 320;

/** JPEG quality for cached thumbnails. */
const THUMBNAIL_QUALITY = 0.82;

/** The cache key for a photo's thumbnail. */
function thumbKey(id: string): string {
  return `thumb:${id}`;
}

/** Encodes a canvas to a JPEG blob, rejecting if the browser returns none. */
function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Thumbnail encoding failed.'))),
      'image/jpeg',
      THUMBNAIL_QUALITY,
    );
  });
}

/** Renders `bitmap` scaled to fit the long-edge target into a fresh JPEG blob. */
async function encodeThumbnail(bitmap: ImageBitmap): Promise<Blob> {
  const scale = Math.min(1, THUMBNAIL_LONG_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D context for thumbnail.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  return canvasToBlob(canvas);
}

/**
 * Returns the cached thumbnail blob for `id`, generating and caching it from the
 * stored original the first time. Returns `null` if the original is missing or
 * cannot be decoded (a broken/unsupported file), so the grid can show a fallback.
 */
export async function getThumbnail(id: string): Promise<Blob | null> {
  const cached = await getBlob(thumbKey(id));
  if (cached) return cached;

  const source = await getBlob(id);
  if (!source) return null;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    return null; // unsupported/corrupt file — no thumbnail
  }
  try {
    const thumb = await encodeThumbnail(bitmap);
    await putBlob(thumbKey(id), thumb);
    return thumb;
  } finally {
    bitmap.close();
  }
}
