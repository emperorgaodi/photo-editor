/**
 * Turns rendered pixels into a downloadable file.
 *
 * Encodes with a DOM `<canvas>` rather than `OffscreenCanvas`: every target
 * browser has it (WebKit on Windows lacks `OffscreenCanvas.convertToBlob`), and
 * encoding stays on the main thread either way (ARCHITECTURE §9).
 */

/** Output formats every supported browser can encode. */
export type ExportFormat = 'jpeg' | 'png' | 'webp';

export interface ExportOptions {
  format: ExportFormat;
  /** 0..1, used by JPEG and WebP; PNG is lossless and ignores it. */
  quality: number;
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { format: 'jpeg', quality: 0.92 };

const MIME_TYPES: Record<ExportFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const EXTENSIONS: Record<ExportFormat, string> = { jpeg: 'jpg', png: 'png', webp: 'webp' };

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
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser cannot encode images.');
  context.putImageData(image, 0, 0);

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
