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
  /** Output sharpening applied after resize: 0 = none, 0.5 = standard, 1 = high. */
  outputSharpening?: number;
  /** Text watermark stamped onto the exported image. */
  watermark?: {
    text: string;
    /** 0..1 opacity. */
    opacity: number;
    position: 'bottomRight' | 'bottomLeft' | 'topRight' | 'topLeft' | 'center';
  };
}

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { format: 'jpeg', quality: 0.92 };

const MIME_TYPES: Record<ExportFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  tiff: 'image/tiff',
  avif: 'image/avif',
};

const EXTENSIONS: Record<ExportFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  tiff: 'tif',
  avif: 'avif',
};

/**
 * Strips path separators and `.`/`..` segments so a crafted or renamed source
 * filename can't escape the export directory when used as a zip entry name
 * (zip-slip).
 */
function sanitizeForFileName(name: string): string {
  return name
    .replace(/[/\\]+/g, '_')
    .split('_')
    .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
    .join('_');
}

/** `holiday.CR3` → `holiday.jpg`; names without an extension just gain one. */
export function exportFileName(
  sourceName: string,
  format: ExportFormat,
  template?: string,
): string {
  const safeName = sanitizeForFileName(sourceName);
  const dot = safeName.lastIndexOf('.');
  const base = dot > 0 ? safeName.slice(0, dot) : safeName;
  const ext = EXTENSIONS[format];
  if (template) {
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const resolved = template
      .replace(/{name}/g, base || 'photo')
      .replace(/{date}/g, date)
      .replace(/{ext}/g, ext)
      .replace(/{year}/g, String(now.getFullYear()))
      .replace(/{month}/g, String(now.getMonth() + 1).padStart(2, '0'))
      .replace(/{day}/g, String(now.getDate()).padStart(2, '0'));
    return resolved.endsWith(`.${ext}`) ? resolved : `${resolved}.${ext}`;
  }
  return `${base || 'photo'}.${ext}`;
}

/**
 * Applies an unsharp mask to ImageData. amount 0..1 controls strength.
 * Uses a simple 3×3 sharpen kernel scaled by amount.
 */
export function sharpenImageData(image: ImageData, amount: number): ImageData {
  if (amount <= 0) return image;
  const { width, height, data } = image;
  const out = new Uint8ClampedArray(data.length);
  const k = amount * 0.6; // max kernel weight
  // 3×3 unsharp kernel: center = 1 + 4k, edge = -k, corner = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const centre = data[i + c]!;
        const n = y > 0 ? data[((y - 1) * width + x) * 4 + c]! : centre;
        const s = y < height - 1 ? data[((y + 1) * width + x) * 4 + c]! : centre;
        const w = x > 0 ? data[(y * width + x - 1) * 4 + c]! : centre;
        const e = x < width - 1 ? data[(y * width + x + 1) * 4 + c]! : centre;
        out[i + c] = Math.min(
          255,
          Math.max(0, Math.round(centre * (1 + 4 * k) - k * (n + s + w + e))),
        );
      }
      out[i + 3] = data[i + 3]!;
    }
  }
  return new ImageData(out, width, height);
}

/**
 * Encodes pixels into an image file.
 *
 * @throws {Error} If the browser cannot encode (e.g. canvas too large), or silently
 *   falls back to PNG for a format it doesn't support — the file would be mislabelled.
 */
export async function encodeImage(image: ImageData, options: ExportOptions): Promise<Blob> {
  const sharpened = options.outputSharpening
    ? sharpenImageData(image, options.outputSharpening)
    : image;

  // TIFF is encoded directly without a canvas — 16-bit lossless.
  if (options.format === 'tiff') {
    const bytes = encodeTiff(sharpened);
    return new Blob([bytes.buffer as ArrayBuffer], { type: MIME_TYPES.tiff });
  }

  const canvas = document.createElement('canvas');
  canvas.width = sharpened.width;
  canvas.height = sharpened.height;
  const colorSpace = options.colorSpace ?? 'srgb';
  const context = canvas.getContext('2d', { colorSpace } as CanvasRenderingContext2DSettings);
  if (!context) throw new Error('This browser cannot encode images.');
  // Re-create ImageData in the target color space so the browser embeds the correct ICC profile.
  const sourceData =
    colorSpace === 'display-p3'
      ? new ImageData(sharpened.data, sharpened.width, sharpened.height, {
          colorSpace: 'display-p3',
        })
      : sharpened;
  context.putImageData(sourceData, 0, 0);

  if (options.watermark?.text) {
    const { text, opacity, position } = options.watermark;
    const fontSize = Math.max(14, Math.round(sharpened.width * 0.025));
    context.save();
    context.globalAlpha = Math.max(0, Math.min(1, opacity));
    context.font = `bold ${fontSize}px sans-serif`;
    context.fillStyle = '#ffffff';
    context.strokeStyle = 'rgba(0,0,0,0.5)';
    context.lineWidth = fontSize * 0.1;
    const pad = fontSize * 0.8;
    const measured = context.measureText(text).width;
    const x =
      position === 'bottomLeft' || position === 'topLeft'
        ? pad
        : position === 'center'
          ? (sharpened.width - measured) / 2
          : sharpened.width - measured - pad;
    const y =
      position === 'topLeft' || position === 'topRight'
        ? fontSize + pad
        : position === 'center'
          ? sharpened.height / 2
          : sharpened.height - pad;
    context.strokeText(text, x, y);
    context.fillText(text, x, y);
    context.restore();
  }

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
