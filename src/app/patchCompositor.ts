/**
 * Composites content-aware-fill patches onto the source bitmap (M6). A patch is a PNG
 * overlay (alpha = filled pixels): cropped to its `rect`, or full-frame for patches
 * saved before cropping existed. The composite is a plain draw of base then each patch. The result becomes the bitmap the renderer holds
 * via `photoLoader.setPatches` / `renderer.setImage`, which is why export and the
 * histogram get the fill for free without touching the render chain.
 *
 * Decoded patch bitmaps are cached by id so re-composites (on undo/redo) are cheap.
 */
import type { RasterPatch } from '@/edits/patch';

const decodeCache = new Map<string, ImageBitmap>();

/** Decodes a patch's PNG to a bitmap, memoised by patch id. */
async function decodePatch(patch: RasterPatch): Promise<ImageBitmap> {
  const cached = decodeCache.get(patch.id);
  if (cached) return cached;
  const bitmap = await createImageBitmap(patch.blob);
  decodeCache.set(patch.id, bitmap);
  return bitmap;
}

/** Forgets cached patch bitmaps whose ids are no longer present (frees memory). */
export function prunePatchCache(keepIds: Iterable<string>): void {
  const keep = new Set(keepIds);
  for (const [id, bitmap] of decodeCache) {
    if (!keep.has(id)) {
      bitmap.close();
      decodeCache.delete(id);
    }
  }
}

/**
 * Returns a new bitmap of `base` with every patch drawn over it, or `base`
 * unchanged when there are no patches. The caller owns the returned bitmap.
 */
export async function composeSource(
  base: ImageBitmap,
  patches: readonly RasterPatch[],
): Promise<ImageBitmap> {
  if (patches.length === 0) return base;
  const canvas = document.createElement('canvas');
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return base;
  ctx.drawImage(base, 0, 0);
  for (const patch of patches) {
    const bitmap = await decodePatch(patch);
    if (patch.rect) ctx.drawImage(bitmap, patch.rect.x, patch.rect.y);
    else ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  }
  return createImageBitmap(canvas);
}
