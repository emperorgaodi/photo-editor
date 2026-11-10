/**
 * Turns a click into a content-aware-fill patch (M6). Crops a window around the
 * clicked disc, runs the PatchMatch worker on just that window (bounded so a
 * click stays fast), and returns a PNG of that window only (alpha marks the removed
 * disc) plus where the window sits in the frame — ready to store as a
 * `RasterPatch` and composite onto the source.
 */
import { inpaintInWorker } from '@/edits/inpaintClient';
import type { PatchRect } from '@/edits/patch';

/** Longest edge the inpaint runs at; larger windows are downscaled to this. */
const MAX_WORK_EDGE = 512;

/** Draws an ImageData to a fresh canvas (helper for scaling/encoding). */
function canvasOf(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')?.putImageData(image, 0, 0);
  return canvas;
}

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
): Promise<{ blob: Blob; rect: PatchRect } | null> {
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

  // Crop the window out of the source.
  const src2d = canvasOf(source).getContext('2d');
  if (!src2d) return null;
  const windowImage = src2d.getImageData(x0, y0, w, h);

  // Downscale the window if it is large, so a click stays snappy.
  const scale = Math.min(1, MAX_WORK_EDGE / Math.max(w, h));
  const ww = Math.max(1, Math.round(w * scale));
  const hh = Math.max(1, Math.round(h * scale));
  let workImage = windowImage;
  if (scale < 1) {
    const scaled = document.createElement('canvas');
    scaled.width = ww;
    scaled.height = hh;
    const ctx = scaled.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvasOf(windowImage), 0, 0, ww, hh);
    workImage = ctx.getImageData(0, 0, ww, hh);
  }

  // Disc mask in the working window (correct row stride ww).
  const mask = new Uint8Array(ww * hh);
  const scx = (cx - x0) * scale;
  const scy = (cy - y0) * scale;
  const sr = r * scale;
  let holes = 0;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < ww; x++) {
      if ((x - scx) ** 2 + (y - scy) ** 2 <= sr * sr) {
        mask[y * ww + x] = 1;
        holes++;
      }
    }
  }
  if (holes === 0) return null;

  const filled = await inpaintInWorker(workImage, mask);

  // Upscale the filled window back to full window size if we downscaled.
  let filledFull = filled;
  if (scale < 1) {
    const up = document.createElement('canvas');
    up.width = w;
    up.height = h;
    const ctx = up.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvasOf(filled), 0, 0, w, h);
    filledFull = ctx.getImageData(0, 0, w, h);
  }

  // Build the window-sized transparent patch, opaque only over the disc.
  const patch = new ImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if ((x - (cx - x0)) ** 2 + (y - (cy - y0)) ** 2 > r * r) continue;
      const i = (y * w + x) * 4;
      patch.data[i] = filledFull.data[i] ?? 0;
      patch.data[i + 1] = filledFull.data[i + 1] ?? 0;
      patch.data[i + 2] = filledFull.data[i + 2] ?? 0;
      patch.data[i + 3] = 255;
    }
  }

  const out = canvasOf(patch);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
  return blob ? { blob, rect: { x: x0, y: y0, width: w, height: h } } : null;
}
