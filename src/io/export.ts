/**
 * Turns rendered pixels into a downloadable file.
 *
 * Encodes with a DOM `<canvas>` rather than `OffscreenCanvas`: every target
 * browser has it (WebKit on Windows lacks `OffscreenCanvas.convertToBlob`), and
 * encoding stays on the main thread either way (ARCHITECTURE §9).
 */
import { encodeTiff } from '@/io/tiff-encode';

/** Output formats every supported browser can encode. */
export type ExportFormat = 'jpeg' | 'png' | 'webp' | 'tiff' | 'avif';

export interface ExportOptions {
  format: ExportFormat;
  /** 0..1, used by JPEG, WebP and AVIF; PNG and TIFF are lossless and ignore it. */
  quality: number;
  /**
   * Canvas color space for ICC embedding. 'display-p3' embeds a P3 ICC profile in the
   * exported PNG/JPEG when the browser supports it. Defaults to 'srgb'.
   */
  colorSpace?: 'srgb' | 'display-p3';
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { format: 'jpeg', quality: 0.92 };

const MIME_TYPES: Record<ExportFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tiff: 'image/tiff',
  avif: 'image/avif',
};

const EXTENSIONS: Record<ExportFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp', tiff: 'tif', avif: 'avif' };

/** `holiday.CR3` → `holiday.jpg`; names without an extension just gain one. */
export function exportFileName(sourceName: string, format: ExportFormat): string {
  const dot = sourceName.lastIndexOf('.');
  const base = dot > 0 ? sourceName.slice(0, dot) : sourceName;
  return `${base || 'photo'}.${EXTENSIONS[format]}`;
}

/**
 * Encodes pixels into an image file.
 *
 * @throws {Error} If the browser cannot encode (e.g. canvas too large), or silently
 *   falls back to PNG for a format it doesn't support — the file would be mislabelled.
 */
export async function encodeImage(image: ImageData, options: ExportOptions): Promise<Blob> {
  // TIFF is encoded directly without a canvas — 16-bit lossless.
  if (options.format === 'tiff') {
    const bytes = encodeTiff(image);
    return new Blob([bytes.buffer as ArrayBuffer], { type: MIME_TYPES.tiff });
  }

  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const colorSpace = options.colorSpace ?? 'srgb';
  const context = canvas.getContext('2d', { colorSpace } as CanvasRenderingContext2DSettings);
  if (!context) throw new Error('This browser cannot encode images.');
  // Re-create ImageData in the target color space so the browser embeds the correct ICC profile.
  const sourceData = colorSpace === 'display-p3'
    ? new ImageData(image.data, image.width, image.height, { colorSpace: 'display-p3' })
    : image;
  context.putImageData(sourceData, 0, 0);

  const type = MIME_TYPES[options.format];
  const quality = Math.min(1, Math.max(0, options.quality));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  // Release the full-size backing store now rather than at garbage collection.
  canvas.width = 0;
  canvas.height = 0;

  if (!blob) throw new Error('The image could not be encoded.');
  if (blob.type !== type) throw new Error(`This browser cannot save ${options.format} files.`);
  return blob;
}

/**
 * Downscales pixels so the longest edge is at most `maxLongEdge`, keeping the
 * aspect ratio. Returns the input untouched when it already fits or the cap is
 * not positive. Never upscales — exporting larger than the source only invents
 * detail. Uses two DOM canvases (source, then a high-quality scaled draw).
 *
 * @throws {Error} If the browser cannot provide a 2D context.
 */
export function resizeImageData(image: ImageData, maxLongEdge: number): ImageData {
  const longEdge = Math.max(image.width, image.height);
  if (maxLongEdge <= 0 || longEdge <= maxLongEdge) return image;

  const scale = maxLongEdge / longEdge;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));

  const source = document.createElement('canvas');
  source.width = image.width;
  source.height = image.height;
  const sourceContext = source.getContext('2d');
  if (!sourceContext) throw new Error('This browser cannot resize images.');
  sourceContext.putImageData(image, 0, 0);

  const target = document.createElement('canvas');
  target.width = width;
  target.height = height;
  const targetContext = target.getContext('2d');
  if (!targetContext) throw new Error('This browser cannot resize images.');
  targetContext.imageSmoothingEnabled = true;
  targetContext.imageSmoothingQuality = 'high';
  targetContext.drawImage(source, 0, 0, width, height);
  const resized = targetContext.getImageData(0, 0, width, height);

  // Release both backing stores now rather than at garbage collection.
  source.width = source.height = 0;
  target.width = target.height = 0;
  return resized;
}

/** Saves a blob through the browser's normal download flow. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  // Revoking synchronously can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
