/**
 * Format-specific decoders for images the browser cannot decode natively (M6):
 * TIFF (via `utif`) and the flattened PSD composite (via `ag-psd`). Each library
 * is a lazy dynamic import, so it becomes its own chunk and only loads when a
 * file of that type is actually opened.
 *
 * Runs inside the decode worker. Each decoder returns `ImageData`; the caller
 * turns that into an `ImageBitmap` with the shared bitmap options. A decoder
 * returns `null` when the file has no usable raster (e.g. an empty TIFF).
 */
import { decodeRaw } from '@/io/decodeRaw';
import type { DecodeStrategy } from '@/io/imageFormat';

/** Interop helper: CJS modules may arrive under `.default` through the bundler. */
function unwrap<T>(mod: T & { default?: T }): T {
  return mod.default ?? mod;
}

/** Builds an ImageData from raw RGBA bytes, copying so the backing buffer is owned. */
function toImageData(rgba: Uint8Array, width: number, height: number): ImageData | null {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) return null;
  return new ImageData(new Uint8ClampedArray(rgba.subarray(0, width * height * 4)), width, height);
}

/** Decodes the first image of a TIFF to RGBA8 `ImageData` (16-bit is down-converted). */
async function decodeTiff(buffer: ArrayBuffer): Promise<ImageData | null> {
  const UTIF = unwrap(await import('utif'));
  const ifds = UTIF.decode(buffer);
  const first = ifds[0];
  if (!first) return null;
  UTIF.decodeImage(buffer, first);
  const rgba = UTIF.toRGBA8(first);
  return toImageData(rgba, first.width, first.height);
}

let psdCanvasReady = false;

/** Decodes a PSD's flattened composite to `ImageData` (layers are out of scope). */
async function decodePsd(buffer: ArrayBuffer): Promise<ImageData | null> {
  const agpsd = await import('ag-psd');
  if (!psdCanvasReady && typeof OffscreenCanvas !== 'undefined') {
    // ag-psd builds pixels through a canvas backend; a worker has no `document`,
    // so point it at an OffscreenCanvas (whose 2D context makes the ImageData).
    agpsd.initializeCanvas(
      (width: number, height: number) =>
        new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement,
    );
    psdCanvasReady = true;
  }
  const psd = agpsd.readPsd(buffer, {
    useImageData: true,
    skipLayerImageData: true,
    skipThumbnail: true,
  });
  return (psd.imageData as ImageData | undefined) ?? null;
}

/**
 * Decodes `file` with the strategy for its detected format. Only called for the
 * non-native strategies; `'native'` never reaches here. Returns `ImageData`, or
 * `null` when the file holds no decodable raster.
 */
export async function decodeWithStrategy(
  strategy: Exclude<DecodeStrategy, 'native'>,
  file: Blob,
  userQual?: number,
): Promise<ImageData | null> {
  const buffer = await file.arrayBuffer();
  switch (strategy) {
    case 'tiff':
      return decodeTiff(buffer);
    case 'psd':
      return decodePsd(buffer);
    case 'raw': {
      const { pixels, width, height } = await decodeRaw(buffer, { userQual });
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < width * height; i++) {
        rgba[i * 4] = (pixels[i * 3]!) >> 8;
        rgba[i * 4 + 1] = (pixels[i * 3 + 1]!) >> 8;
        rgba[i * 4 + 2] = (pixels[i * 3 + 2]!) >> 8;
        rgba[i * 4 + 3] = 255;
      }
      return new ImageData(rgba, width, height);
    }
  }
}
