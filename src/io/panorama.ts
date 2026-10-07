/**
 * Horizontal panorama stitching for #135. Places N images side-by-side after
 * scaling all of them to a common height (the shortest image wins to avoid
 * upscaling artefacts).
 *
 * ponytail: no feature-matching, no blending seams. Works for hand-held shots
 * with a roughly level horizon. Add overlap detection + feather blending when
 * seam artifacts are reported.
 */

/** Stitches N images into one horizontal panorama. All images must be decoded. */
export function stitchPanorama(images: readonly ImageData[]): ImageData {
  if (images.length === 0) throw new Error('stitchPanorama: no images');
  if (images.length === 1) return images[0]!;

  const targetH = Math.min(...images.map((img) => img.height));

  // Scale each image to targetH while preserving aspect ratio.
  const scaled = images.map((img) => {
    if (img.height === targetH) return img;
    const scale = targetH / img.height;
    const w = Math.round(img.width * scale);
    const canvas = new OffscreenCanvas(w, targetH);
    const ctx = canvas.getContext('2d')!;
    const src = new OffscreenCanvas(img.width, img.height);
    src.getContext('2d')!.putImageData(img, 0, 0);
    ctx.drawImage(src, 0, 0, w, targetH);
    return ctx.getImageData(0, 0, w, targetH);
  });

  const totalW = scaled.reduce((s, img) => s + img.width, 0);
  const out = new Uint8ClampedArray(totalW * targetH * 4);

  let x = 0;
  for (const img of scaled) {
    for (let row = 0; row < targetH; row++) {
      const srcOff = row * img.width * 4;
      const dstOff = (row * totalW + x) * 4;
      out.set(img.data.subarray(srcOff, srcOff + img.width * 4), dstOff);
    }
    x += img.width;
  }

  return new ImageData(out, totalW, targetH);
}
