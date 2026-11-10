/**
 * Turns a masked region of the photo into a cropped overlay patch (M6, issue #187).
 *
 * `fillWindow` is the shared pipeline: crop a window around the region, shrink it so a
 * click stays fast, let a "filler" paint the masked pixels, scale back up and write a
 * window-sized PNG whose alpha marks the filled pixels. Two entry points use it:
 *
 * - `fillRegion`: a round click-fill, filled with PatchMatch (the content-aware fill tool).
 * - `removeObject`: an arbitrary painted mask, filled by the MI-GAN model, falling back
 *   to PatchMatch if the model cannot be used (the Remove tool).
 */
import { inpaintInWorker } from '@/edits/inpaintClient';
import type { PatchRect } from '@/edits/patch';

/** Longest edge the filler runs at; larger windows are downscaled to this. */
const MAX_WORK_EDGE = 512;
/** Remove refuses a mask whose bounding box covers more of the photo than this. */
const MAX_REMOVE_COVERAGE = 0.6;
/** How far the Remove patch's alpha edge is softened, in window pixels. */
const REMOVE_FEATHER_PX = 2;

/** A filled patch: the PNG of one window, and where that window sits in the photo. */
export interface FillResult {
  blob: Blob;
  rect: PatchRect;
}

/** Which engine painted a removal. */
export type RemoveEngine = 'migan' | 'patchmatch';

/** The mask is too big to remove in one go. */
export class RemoveAreaTooLargeError extends Error {
  override readonly name = 'RemoveAreaTooLargeError';
}

/** Paints the masked (non-zero) pixels of `image` and returns the whole image. */
type Filler = (image: ImageData, mask: Uint8Array) => Promise<ImageData>;

/** Draws an ImageData to a fresh canvas (helper for scaling/encoding). */
function canvasOf(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
}

/** `image` scaled to `width`×`height`, or null if no 2D canvas is available. */
function scaleImage(image: ImageData, width: number, height: number): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(canvasOf(image), 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

/**
 * Smooths a 0/1 mask into 0..1 coverage with a box blur of `radius` pixels, so a patch
 * fades in at its edge instead of ending in a hard line. Radius 0 just returns 0/1.
 */
function softenMask(mask: Uint8Array, width: number, height: number, radius: number): Float32Array {
  const out = new Float32Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = mask[i] ? 1 : 0;
  if (radius <= 0) return out;
  const size = 2 * radius + 1;
  const tmp = new Float32Array(mask.length);
  // Horizontal then vertical box blur (clamped at the window edge).
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        sum += out[y * width + Math.min(width - 1, Math.max(0, x + k))]!;
      }
      tmp[y * width + x] = sum / size;
    }
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        sum += tmp[Math.min(height - 1, Math.max(0, y + k)) * width + x]!;
      }
      out[y * width + x] = sum / size;
    }
  }
  return out;
}

/**
 * Fills `windowMask` (one byte per pixel of `rect`, non-zero = fill) with `fill` and
 * returns the window as a PNG patch, or null if nothing is masked.
 *
 * @param feather Pixels over which the patch's alpha fades at the mask edge (0 = hard).
 */
async function fillWindow(
  source: ImageData,
  rect: PatchRect,
  windowMask: Uint8Array,
  fill: Filler,
  feather: number,
): Promise<FillResult | null> {
  const { x: x0, y: y0, width: w, height: h } = rect;
  if (!windowMask.some((v) => v)) return null;

  // Crop the window out of the source.
  const src2d = canvasOf(source).getContext('2d');
  if (!src2d) return null;
  const windowImage = src2d.getImageData(x0, y0, w, h);

  // Downscale the window if it is large, so a click stays snappy. The mask shrinks
  // as "any masked pixel in the cell" so a thin stroke cannot vanish.
  const scale = Math.min(1, MAX_WORK_EDGE / Math.max(w, h));
  const ww = Math.max(1, Math.round(w * scale));
  const hh = Math.max(1, Math.round(h * scale));
  const workImage = scale < 1 ? scaleImage(windowImage, ww, hh) : windowImage;
  if (!workImage) return null;
  let workMask = windowMask;
  if (scale < 1) {
    workMask = new Uint8Array(ww * hh);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!windowMask[y * w + x]) continue;
        const wx = Math.min(ww - 1, Math.floor(x * scale));
        const wy = Math.min(hh - 1, Math.floor(y * scale));
        workMask[wy * ww + wx] = 1;
      }
    }
  }

  const filled = await fill(workImage, workMask);
  const filledFull = scale < 1 ? scaleImage(filled, w, h) : filled;
  if (!filledFull) return null;

  // The patch: the filler's pixels, visible (alpha) only where the mask is.
  const coverage = softenMask(windowMask, w, h, feather);
  const patch = new ImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const alpha = coverage[i]!;
    if (alpha <= 0) continue;
    patch.data[i * 4] = filledFull.data[i * 4] ?? 0;
    patch.data[i * 4 + 1] = filledFull.data[i * 4 + 1] ?? 0;
    patch.data[i * 4 + 2] = filledFull.data[i * 4 + 2] ?? 0;
    patch.data[i * 4 + 3] = Math.round(alpha * 255);
  }
  const out = canvasOf(patch);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
  return blob ? { blob, rect } : null;
}

/** PatchMatch in a worker (transfers the image's buffer, so pass a copy you own). */
const patchMatchFiller: Filler = (image, mask) => inpaintInWorker(image, mask);

/**
 * Fills a circular region centred at (cx, cy) with radius `radiusPx` (all in
 * source pixels) using content sampled from around it. Returns a PNG blob of the
 * surrounding window (transparent except the filled disc) and that window's
 * position in the frame, or null if the region is empty.
 */
export async function fillRegion(
  source: ImageData,
  cx: number,
  cy: number,
  radiusPx: number,
): Promise<FillResult | null> {
  const { width, height } = source;
  const r = Math.max(1, Math.round(radiusPx));
  // Window = the disc plus a margin of context to sample texture from.
  const margin = Math.max(8, r);
  const x0 = Math.max(0, Math.floor(cx - r - margin));
  const y0 = Math.max(0, Math.floor(cy - r - margin));
  const x1 = Math.min(width, Math.ceil(cx + r + margin));
  const y1 = Math.min(height, Math.ceil(cy + r + margin));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return null;

  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - (cx - x0)) ** 2 + (y - (cy - y0)) ** 2 <= r * r) mask[y * w + x] = 1;
    }
  }
  return fillWindow(source, { x: x0, y: y0, width: w, height: h }, mask, patchMatchFiller, 0);
}

/** Bounding box of the masked pixels (`mask` is `width`×`height`), or null if none. */
function maskBounds(
  mask: Uint8Array,
  width: number,
  height: number,
): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (!mask[row + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/** MI-GAN if it can run, else PatchMatch; records which one painted. */
async function modelOrPatchMatch(
  image: ImageData,
  mask: Uint8Array,
  used: { engine: RemoveEngine },
): Promise<ImageData> {
  try {
    const { aiInpaint } = await import('@/ai/aiInpaint');
    const result = await aiInpaint(image, mask);
    used.engine = 'migan';
    return result;
  } catch (error) {
    console.warn('[remove] AI inpaint unavailable, using PatchMatch:', error);
    used.engine = 'patchmatch';
    return inpaintInWorker(image, mask);
  }
}

/**
 * Removes the painted area of `mask` (one byte per source pixel, non-zero = remove)
 * and returns the cropped patch that covers it, or null if nothing is masked. The
 * MI-GAN model paints it; if the model cannot run, PatchMatch does.
 *
 * @throws {RemoveAreaTooLargeError} The mask's bounding box covers most of the photo.
 */
export async function removeObject(
  source: ImageData,
  mask: Uint8Array,
): Promise<(FillResult & { engine: RemoveEngine }) | null> {
  const { width, height } = source;
  if (mask.length !== width * height) throw new Error('removeObject: mask size mismatch');
  const box = maskBounds(mask, width, height);
  if (!box) return null;
  const boxW = box.x1 - box.x0;
  const boxH = box.y1 - box.y0;
  if ((boxW * boxH) / (width * height) > MAX_REMOVE_COVERAGE) {
    throw new RemoveAreaTooLargeError('The area to remove is too large.');
  }

  // Window = the mask's box plus context: half its larger side each way, at least 64 px.
  const margin = Math.max(64, Math.ceil(Math.max(boxW, boxH) / 2));
  const x0 = Math.max(0, box.x0 - margin);
  const y0 = Math.max(0, box.y0 - margin);
  const x1 = Math.min(width, box.x1 + margin);
  const y1 = Math.min(height, box.y1 + margin);
  const w = x1 - x0;
  const h = y1 - y0;
  const windowMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const from = (y0 + y) * width + x0;
    windowMask.set(mask.subarray(from, from + w), y * w);
  }

  const used = { engine: 'patchmatch' as RemoveEngine };
  const fill = await fillWindow(
    source,
    { x: x0, y: y0, width: w, height: h },
    windowMask,
    (image, m) => modelOrPatchMatch(image, m, used),
    REMOVE_FEATHER_PX,
  );
  return fill ? { ...fill, engine: used.engine } : null;
}
