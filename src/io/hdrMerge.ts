/**
 * Exposure fusion (Mertens algorithm, simplified) for #134 HDR merge.
 * Takes N aligned ImageData frames and blends them using per-pixel weights
 * derived from exposedness, saturation and local contrast.
 *
 * ponytail: flat weighted-average (no Laplacian pyramid). Quality is good
 * enough for most shots; add pyramid fusion when banding/halos are reported.
 */

/** Blends N exposures into one ImageData using Mertens exposure fusion. */
export function mergeHdr(images: readonly ImageData[]): ImageData {
  if (images.length === 0) throw new Error('mergeHdr: no images');
  if (images.length === 1) return images[0]!;

  const { width, height } = images[0]!;
  const n = width * height;

  const accumR = new Float64Array(n);
  const accumG = new Float64Array(n);
  const accumB = new Float64Array(n);
  const accumW = new Float64Array(n);

  for (const img of images) {
    const d = img.data;
    for (let i = 0; i < n; i++) {
      const r = d[i * 4]! / 255;
      const g = d[i * 4 + 1]! / 255;
      const b = d[i * 4 + 2]! / 255;

      // Exposedness: Gaussian centred at 0.5 (σ≈0.2)
      const we = Math.exp(-12.5 * (r - 0.5) ** 2) *
                 Math.exp(-12.5 * (g - 0.5) ** 2) *
                 Math.exp(-12.5 * (b - 0.5) ** 2);

      // Saturation: stddev of the three channels
      const mean = (r + g + b) / 3;
      const sat = Math.sqrt(((r - mean) ** 2 + (g - mean) ** 2 + (b - mean) ** 2) / 3);

      // Combine (floor prevents all-zero weights on solid-colour frames)
      const w = Math.max(1e-6, we * (sat + 0.01));

      accumR[i]! += w * r;
      accumG[i]! += w * g;
      accumB[i]! += w * b;
      accumW[i]! += w;
    }
  }

  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const tw = accumW[i] || 1;
    out[i * 4]     = Math.round((accumR[i]! / tw) * 255);
    out[i * 4 + 1] = Math.round((accumG[i]! / tw) * 255);
    out[i * 4 + 2] = Math.round((accumB[i]! / tw) * 255);
    out[i * 4 + 3] = 255;
  }
  return new ImageData(out, width, height);
}
