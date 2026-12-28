/**
 * Turns an image file into an upright, GPU-ready `ImageBitmap`.
 *
 * Runs inside the decode worker, but depends only on an injected
 * `createImageBitmap`, so it is unit tested directly. It never throws: every
 * outcome is a serializable {@link DecodeResult}, because exceptions do not
 * survive the trip back across a worker boundary.
 */
import { decodeWithStrategy } from '@/io/decoders';
import {
  decodeStrategyFor,
  detectImageFormat,
  formatLabel,
  FORMAT_SNIFF_BYTES,
  SUPPORTED_FORMAT_LABELS,
  type ImageFormat,
} from '@/io/imageFormat';

/** Size caps applied before and after decoding. */
export interface DecodeLimits {
  maxFileBytes: number;
  maxPixels: number;
}

const BYTES_PER_MB = 1024 * 1024;
const PIXELS_PER_MP = 1_000_000;

/**
 * Stops a single file from exhausting memory. 200 MB is far above any single
 * JPEG, PNG or WebP photograph; 200 MP covers medium-format sensors, and an
 * RGBA8 bitmap that size already occupies ~800 MB.
 */
export const DECODE_LIMITS: DecodeLimits = {
  maxFileBytes: 200 * BYTES_PER_MB,
  maxPixels: 200 * PIXELS_PER_MP,
};

/**
 * - `imageOrientation: 'from-image'` applies EXIF rotation, so pixels arrive upright.
 * - `premultiplyAlpha: 'none'` keeps colour exact where a PNG is transparent.
 * - `colorSpaceConversion: 'default'` converts embedded ICC profiles to sRGB,
 *   which is what the M1 input pass assumes. M7 replaces this for wide gamut.
 */
export const BITMAP_OPTIONS: ImageBitmapOptions = {
  imageOrientation: 'from-image',
  premultiplyAlpha: 'none',
  colorSpaceConversion: 'default',
};

/** Machine-readable reasons a decode can fail. */
export type DecodeErrorCode =
  | 'unsupported-format'
  | 'file-too-large'
  | 'image-too-large'
  | 'decode-failed'
  | 'worker-failed'
  | 'aborted';

/** A successfully decoded image. Whoever receives it owns `bitmap` and must `close()` it. */
export interface DecodedImage {
  bitmap: ImageBitmap;
  width: number;
  height: number;
  format: ImageFormat;
}

/** Outcome of a decode, shaped to be posted between threads. */
export type DecodeResult =
  { ok: true; image: DecodedImage } | { ok: false; code: DecodeErrorCode; message: string };

/** Thrown on the main thread when a file cannot be decoded. */
export class DecodeError extends Error {
  override name = 'DecodeError';

  /**
   * @param code Machine-readable reason, for branching in callers.
   * @param fileName Name of the file that failed, for display.
   * @param message Human-readable explanation.
   */
  constructor(
    readonly code: DecodeErrorCode,
    readonly fileName: string,
    message: string,
  ) {
    super(message);
  }
}

/** Platform functions the decoder needs, injected so tests can supply fakes. */
export interface DecodeDeps {
  createImageBitmap: (
    image: ImageBitmapSource,
    options: ImageBitmapOptions,
  ) => Promise<ImageBitmap>;
  /** LibRaw demosaic algorithm (0=linear … 12=AAHD). Default 3=AHD. */
  userQual?: number;
}

function failure(code: DecodeErrorCode, message: string): DecodeResult {
  return { ok: false, code, message };
}

/** Reads the leading bytes used for format detection, or `null` if the file is unreadable. */
async function readHeader(file: Blob): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await file.slice(0, FORMAT_SNIFF_BYTES).arrayBuffer());
  } catch {
    return null;
  }
}

/**
 * Validates and decodes an image file.
 *
 * @param file The file to decode. Its bytes decide the format; the name only tells RAW from TIFF.
 * @param deps Platform functions, injected for testability.
 * @param limits Size caps. Defaults to {@link DECODE_LIMITS}.
 * @returns A success carrying an upright bitmap, or a failure with a reason code. Never rejects.
 */
export async function decodeImage(
  file: Blob,
  deps: DecodeDeps,
  limits: DecodeLimits = DECODE_LIMITS,
): Promise<DecodeResult> {
  if (file.size > limits.maxFileBytes) {
    const limitMb = Math.round(limits.maxFileBytes / BYTES_PER_MB);
    return failure('file-too-large', `The file is larger than the ${limitMb} MB limit.`);
  }

  const header = await readHeader(file);
  if (!header) {
    return failure(
      'decode-failed',
      'The file could not be read. It may have been moved or deleted.',
    );
  }

  const format = detectImageFormat(header, file instanceof File ? file.name : '');
  if (!format) {
    const supported = SUPPORTED_FORMAT_LABELS.join(', ');
    return failure('unsupported-format', `Unsupported file type. Supported formats: ${supported}.`);
  }

  const strategy = decodeStrategyFor(format);
  let bitmap: ImageBitmap;
  try {
    if (strategy === 'native') {
      bitmap = await deps.createImageBitmap(file, BITMAP_OPTIONS);
    } else {
      const imageData = await decodeWithStrategy(strategy, file, deps.userQual);
      if (!imageData) {
        return failure('decode-failed', `The ${formatLabel(format)} file has no decodable image.`);
      }
      bitmap = await deps.createImageBitmap(imageData, BITMAP_OPTIONS);
    }
  } catch {
    // These decode only where the browser supports them natively.
    if (format === 'heic' || format === 'jxl' || format === 'avif') {
      return failure(
        'unsupported-format',
        `${formatLabel(format)} is not supported by this browser.`,
      );
    }
    return failure('decode-failed', 'The image could not be decoded. The file may be corrupt.');
  }

  return checkedResult(bitmap, format, limits);
}

/** Enforces the pixel cap, releasing the bitmap if it is rejected. */
function checkedResult(
  bitmap: ImageBitmap,
  format: ImageFormat,
  limits: DecodeLimits,
): DecodeResult {
  const { width, height } = bitmap;
  if (width * height > limits.maxPixels) {
    bitmap.close();
    const megapixels = Math.round((width * height) / PIXELS_PER_MP);
    const limitMp = Math.round(limits.maxPixels / PIXELS_PER_MP);
    return failure('image-too-large', `The image is ${megapixels} MP; the limit is ${limitMp} MP.`);
  }
  return { ok: true, image: { bitmap, width, height, format } };
}
