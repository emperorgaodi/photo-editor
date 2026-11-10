/**
 * Turns the Remove tool's painted dabs into a per-pixel mask for `removeObject`.
 * Pure, so it can be tested without a canvas.
 */
import type { BrushDab } from '@/edits/mask';

/**
 * Rasterises `dabs` (normalised image coordinates; radius as a share of the shorter
 * side) onto a `width`×`height` mask: 1 = remove. Later `erase` dabs clear what
 * earlier dabs set.
 */
export function rasterizeDabs(
  dabs: readonly BrushDab[],
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  const shorter = Math.min(width, height);
  for (const dab of dabs) {
    const cx = dab.x * width;
    const cy = dab.y * height;
    const r = Math.max(1, dab.radius * shorter);
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r));
    const y1 = Math.min(height - 1, Math.ceil(cy + r));
    const value = dab.erase ? 0 : 1;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        // Compare pixel centres to the dab centre.
        if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) mask[y * width + x] = value;
      }
    }
  }
  return mask;
}
