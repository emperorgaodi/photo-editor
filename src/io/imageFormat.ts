/**
 * Image format detection by file signature ("magic bytes").
 *
 * A file's extension and its browser-reported MIME type are both controlled by
 * whoever named the file, so the decoder trusts only the bytes themselves.
 * Formats added later (TIFF, HEIC, JPEG XL, RAW — M6/M7) are new table rows.
 */

/** Formats the decoder currently accepts. */
export type ImageFormat = 'jpeg' | 'png' | 'webp';

interface FormatSignature {
  format: ImageFormat;
  label: string;
  /** Used only as a file-picker hint; detection never trusts it. */
  mimeType: string;
  matches: (header: Uint8Array) => boolean;
}

const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const; // "RIFF"
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const; // "WEBP"
/** WebP is a RIFF container: 4-byte "RIFF", 4-byte size, then "WEBP". */
const WEBP_FOURCC_OFFSET = 8;

/** True when `bytes` contains `signature` starting at `offset`. */
function hasBytesAt(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

const SIGNATURES: readonly FormatSignature[] = [
  {
    format: 'jpeg',
    label: 'JPEG',
    mimeType: 'image/jpeg',
    matches: (header) => hasBytesAt(header, JPEG_MAGIC),
  },
  {
    format: 'png',
    label: 'PNG',
    mimeType: 'image/png',
    matches: (header) => hasBytesAt(header, PNG_MAGIC),
  },
  {
    format: 'webp',
    label: 'WebP',
    mimeType: 'image/webp',
    matches: (header) =>
      hasBytesAt(header, RIFF_MAGIC) && hasBytesAt(header, WEBP_MAGIC, WEBP_FOURCC_OFFSET),
  },
];

/** Bytes needed from the start of a file to identify every supported format. */
export const FORMAT_SNIFF_BYTES = 12;

/** Display names of the supported formats, in detection order. */
export const SUPPORTED_FORMAT_LABELS: readonly string[] = SIGNATURES.map(({ label }) => label);

/** MIME types of the supported formats, for a file input's `accept` hint. */
export const SUPPORTED_MIME_TYPES: readonly string[] = SIGNATURES.map(({ mimeType }) => mimeType);

/**
 * Identifies an image format from the first bytes of a file.
 *
 * @param header Bytes from the start of the file. Fewer than
 *   {@link FORMAT_SNIFF_BYTES} is allowed; it simply may not match.
 * @returns The detected format, or `null` when no supported signature matches.
 */
export function detectImageFormat(header: Uint8Array): ImageFormat | null {
  return SIGNATURES.find((signature) => signature.matches(header))?.format ?? null;
}
