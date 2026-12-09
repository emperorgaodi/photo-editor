/**
 * Thumbnail generation and cache (M6). Each library photo gets a small JPEG
 * thumbnail, cached in the `blobs` store under a `thumb:` key so it is generated
 * once and survives reloads. The heavy decode runs off the main thread inside
 * `createImageBitmap`, so no explicit worker is needed (ponytail: a dedicated
 * worker pool is the upgrade only if decoding ever blocks visibly).
 */
import { getBlob, putBlob, setPhotoAnalysis } from '@/library/db';
import { dHash, toGrayscale, varianceOfLaplacian } from '@/library/imageAnalysis';

/** Long-edge size of a generated thumbnail, in CSS-ish px (retina-friendly). */
export const THUMBNAIL_LONG_EDGE = 320;

/** Long-edge size of the loupe preview: big enough to inspect, small to cache. */
export const PREVIEW_LONG_EDGE = 1024;

/** JPEG quality for cached thumbnails. */
const THUMBNAIL_QUALITY = 0.82;

/** JPEG quality for the larger loupe preview. */
const PREVIEW_QUALITY = 0.88;

/** The cache key for a photo's thumbnail. */
function thumbKey(id: string): string {
  return `thumb:${id}`;
}

/** The cache key for a photo's loupe preview. */
function previewKey(id: string): string {
  return `preview:${id}`;
}

/** Encodes a canvas to a JPEG blob, rejecting if the browser returns none. */
function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Image encoding failed.'))),
      'image/jpeg',
      quality,
    );
  });
}

/** Draws `bitmap` scaled to fit `longEdge` onto a fresh canvas (never upscales). */
function scaleToCanvas(bitmap: ImageBitmap, longEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D context for image scaling.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

/** A generated thumbnail plus the pixels used to analyse it (blur/dHash). */
interface GeneratedThumbnail {
  blob: Blob;
  imageData: ImageData;
}

/** Renders `bitmap` scaled to fit the long-edge target and reads its pixels. */
async function encodeThumbnail(bitmap: ImageBitmap): Promise<GeneratedThumbnail> {
  const canvas = scaleToCanvas(bitmap, THUMBNAIL_LONG_EDGE);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D context for thumbnail.');
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const blob = await canvasToBlob(canvas, THUMBNAIL_QUALITY);
  return { blob, imageData };
}

/**
 * Computes and persists the blur score and perceptual hash from a thumbnail's
 * pixels (M6). Fire-and-forget from `getThumbnail`; failures are swallowed so a
 * thumbnail is still returned even if analysis or its write fails.
 */
async function analyzeAndStore(id: string, imageData: ImageData): Promise<void> {
  try {
    const { data, width, height } = imageData;
    const gray = toGrayscale(data, width, height);
    await setPhotoAnalysis(id, {
      blurScore: varianceOfLaplacian(gray, width, height),
      dHash: dHash(gray, width, height),
    });
  } catch {
    // Analysis is best-effort; the thumbnail itself is what matters.
  }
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
    const { blob, imageData } = await encodeThumbnail(bitmap);
    await putBlob(thumbKey(id), blob);
    await analyzeAndStore(id, imageData);
    return blob;
  } finally {
    bitmap.close();
  }
}

/**
 * Generates a small thumbnail blob straight from a File/Blob, with no cache and
 * no DB write. Used by the import picker, where the photos are not yet in the
 * library. Returns `null` for an undecodable file so the tile shows a
 * placeholder. Decoding full-resolution originals for every tile is what made
 * the picker lag — this downscales to THUMBNAIL_LONG_EDGE before display.
 */
export async function thumbnailFromFile(file: Blob): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null; // unsupported/corrupt file, or no createImageBitmap (e.g. jsdom)
  }
  try {
    return await canvasToBlob(scaleToCanvas(bitmap, THUMBNAIL_LONG_EDGE), THUMBNAIL_QUALITY);
  } finally {
    bitmap.close();
  }
}

/**
 * Returns the cached ~1024px loupe preview for `id`, generating and caching it
 * from the stored original the first time. Keeps the loupe off the full-size
 * original (which can be tens of MB). Returns `null` if the original is missing
 * or cannot be decoded, so the loupe can fall back or show nothing.
 */
export async function getPreview(id: string): Promise<Blob | null> {
  const cached = await getBlob(previewKey(id));
  if (cached) return cached;

  const source = await getBlob(id);
  if (!source) return null;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    return null; // unsupported/corrupt file — no preview
  }
  try {
    const blob = await canvasToBlob(scaleToCanvas(bitmap, PREVIEW_LONG_EDGE), PREVIEW_QUALITY);
    await putBlob(previewKey(id), blob);
    return blob;
  } finally {
    bitmap.close();
  }
}
