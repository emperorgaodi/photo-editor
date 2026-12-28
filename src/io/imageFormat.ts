/**
 * Image format detection by file signature ("magic bytes").
 *
 * A file's extension and its browser-reported MIME type are both controlled by
 * whoever named the file, so the decoder trusts only the bytes themselves.
 * Formats added later (TIFF, HEIC, JPEG XL, RAW — M6/M7) are new table rows.
 */

/** Formats the decoder currently accepts. */
export type ImageFormat =
  'jpeg' | 'png' | 'webp' | 'gif' | 'bmp' | 'avif' | 'tiff' | 'heic' | 'jxl' | 'psd' | 'raw';

/** How a format reaches pixels: the browser natively, or a JS decoder (M6). */
export type DecodeStrategy = 'native' | 'tiff' | 'psd' | 'raw';

interface FormatSignature {
  format: ImageFormat;
  label: string;
  /** Used only as a file-picker hint; detection never trusts it. */
  mimeType: string;
  /**
   * Which code path decodes this format: `'native'` uses the browser's
   * `createImageBitmap`; the others name a dedicated decoder (M6).
   */
  strategy: DecodeStrategy;
  matches: (header: Uint8Array) => boolean;
}

const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const RIFF_MAGIC = [0x52, 0x49, 0x46, 0x46] as const; // "RIFF"
const WEBP_MAGIC = [0x57, 0x45, 0x42, 0x50] as const; // "WEBP"
/** WebP is a RIFF container: 4-byte "RIFF", 4-byte size, then "WEBP". */
const WEBP_FOURCC_OFFSET = 8;
const TIFF_LE_MAGIC = [0x49, 0x49, 0x2a, 0x00] as const; // "II*\0" little-endian
const TIFF_BE_MAGIC = [0x4d, 0x4d, 0x00, 0x2a] as const; // "MM\0*" big-endian
// RAW camera format signatures (must be checked BEFORE TIFF since some share its byte order mark)
const CR2_MAGIC = [0x43, 0x52] as const; // "CR" at offset 8 in a TIFF-LE file
const CR2_OFFSET = 8;
const CR3_BRAND = 'crx '; // ISO-BMFF ftyp brand for Canon CR3
const RAF_MAGIC = [0x46, 0x55, 0x4a, 0x49, 0x46, 0x49, 0x4c, 0x4d] as const; // "FUJIFILM"
const RW2_MAGIC = [0x49, 0x49, 0x55, 0x00] as const; // Panasonic RW2
const ORF_MAGIC_LE = [0x49, 0x49, 0x52, 0x4f] as const; // "IIRO" Olympus LE
const ORF_MAGIC_BE = [0x4d, 0x4d, 0x4f, 0x52] as const; // "MMOR" Olympus BE
const PSD_MAGIC = [0x38, 0x42, 0x50, 0x53] as const; // "8BPS"
const FTYP_MAGIC = [0x66, 0x74, 0x79, 0x70] as const; // "ftyp" at box offset 4
const FTYP_OFFSET = 4;
const FTYP_BRAND_OFFSET = 8;
/** ISO-BMFF brands that mean HEIF/HEIC still-image content. */
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'heim', 'heis'];
const JXL_CODESTREAM_MAGIC = [0xff, 0x0a] as const; // raw JPEG XL codestream
// JPEG XL ISO-BMFF container: a 12-byte signature box.
const JXL_CONTAINER_MAGIC = [
  0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a,
] as const;

const GIF_MAGIC = [0x47, 0x49, 0x46, 0x38] as const; // "GIF8"
const BMP_MAGIC = [0x42, 0x4d] as const; // "BM"
const AVIF_BRANDS = ['avif', 'avis'];

/**
 * Extensions of camera RAW files. Nikon, Sony, Pentax and DNG files carry an ordinary
 * TIFF header, so for these the name is the only cheap way to tell them from a scan.
 */
const RAW_EXTENSIONS = 'cr2 cr3 nef nrw arw srf sr2 dng raf rw2 orf pef'.split(' ');

/** Whether a file name ends in a camera RAW extension. */
export function isRawFileName(name: string): boolean {
  return RAW_EXTENSIONS.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
}

/** True when `bytes` contains `signature` starting at `offset`. */
function hasBytesAt(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

/** Reads a 4-char ASCII brand from `bytes` at `offset`, or '' if out of range. */
function fourCharAt(bytes: Uint8Array, offset: number): string {
  if (bytes.length < offset + 4) return '';
  return String.fromCharCode(...bytes.slice(offset, offset + 4));
}

const SIGNATURES: readonly FormatSignature[] = [
  {
    format: 'jpeg',
    label: 'JPEG',
    mimeType: 'image/jpeg',
    strategy: 'native',
    matches: (header) => hasBytesAt(header, JPEG_MAGIC),
  },
  {
    format: 'png',
    label: 'PNG',
    mimeType: 'image/png',
    strategy: 'native',
    matches: (header) => hasBytesAt(header, PNG_MAGIC),
  },
  {
    format: 'webp',
    label: 'WebP',
    mimeType: 'image/webp',
    strategy: 'native',
    matches: (header) =>
      hasBytesAt(header, RIFF_MAGIC) && hasBytesAt(header, WEBP_MAGIC, WEBP_FOURCC_OFFSET),
  },
  {
    format: 'gif',
    label: 'GIF',
    mimeType: 'image/gif',
    strategy: 'native',
    matches: (header) => hasBytesAt(header, GIF_MAGIC),
  },
  {
    format: 'bmp',
    label: 'BMP',
    mimeType: 'image/bmp',
    strategy: 'native',
    matches: (header) => hasBytesAt(header, BMP_MAGIC),
  },
  {
    format: 'avif',
    label: 'AVIF',
    mimeType: 'image/avif',
    strategy: 'native',
    matches: (header) =>
      hasBytesAt(header, FTYP_MAGIC, FTYP_OFFSET) &&
      AVIF_BRANDS.includes(fourCharAt(header, FTYP_BRAND_OFFSET)),
  },
  {
    // CR2 (Canon): TIFF-LE byte-order mark + "CR" at offset 8 — must precede the TIFF entry.
    format: 'raw',
    label: 'CR2',
    mimeType: 'image/x-canon-cr2',
    strategy: 'raw',
    matches: (header) =>
      hasBytesAt(header, TIFF_LE_MAGIC) && hasBytesAt(header, CR2_MAGIC, CR2_OFFSET),
  },
  {
    // CR3 (Canon): ISO-BMFF container with "crx " ftyp brand — must precede the HEIC entry.
    format: 'raw',
    label: 'CR3',
    mimeType: 'image/x-canon-cr3',
    strategy: 'raw',
    matches: (header) =>
      hasBytesAt(header, FTYP_MAGIC, FTYP_OFFSET) &&
      fourCharAt(header, FTYP_BRAND_OFFSET) === CR3_BRAND,
  },
  {
    // RAF (Fujifilm): unique 8-byte "FUJIFILM" magic.
    format: 'raw',
    label: 'RAF',
    mimeType: 'image/x-fuji-raf',
    strategy: 'raw',
    matches: (header) => hasBytesAt(header, RAF_MAGIC),
  },
  {
    // RW2 (Panasonic): custom TIFF-like header, distinguishable by 3rd-byte 0x55.
    format: 'raw',
    label: 'RW2',
    mimeType: 'image/x-panasonic-rw2',
    strategy: 'raw',
    matches: (header) => hasBytesAt(header, RW2_MAGIC),
  },
  {
    // ORF (Olympus): custom little-endian "IIRO" or big-endian "MMOR" magic.
    format: 'raw',
    label: 'ORF',
    mimeType: 'image/x-olympus-orf',
    strategy: 'raw',
    matches: (header) => hasBytesAt(header, ORF_MAGIC_LE) || hasBytesAt(header, ORF_MAGIC_BE),
  },
  {
    format: 'tiff',
    label: 'TIFF',
    mimeType: 'image/tiff',
    strategy: 'tiff',
    matches: (header) => hasBytesAt(header, TIFF_LE_MAGIC) || hasBytesAt(header, TIFF_BE_MAGIC),
  },
  {
    format: 'psd',
    label: 'PSD',
    mimeType: 'image/vnd.adobe.photoshop',
    strategy: 'psd',
    matches: (header) => hasBytesAt(header, PSD_MAGIC),
  },
  {
    // HEIC/HEIF decode natively only where the browser supports it (e.g. Safari).
    format: 'heic',
    label: 'HEIC',
    mimeType: 'image/heic',
    strategy: 'native',
    matches: (header) =>
      hasBytesAt(header, FTYP_MAGIC, FTYP_OFFSET) &&
      HEIF_BRANDS.includes(fourCharAt(header, FTYP_BRAND_OFFSET)),
  },
  {
    // JPEG XL decodes natively only where the browser supports it.
    format: 'jxl',
    label: 'JPEG XL',
    mimeType: 'image/jxl',
    strategy: 'native',
    matches: (header) =>
      hasBytesAt(header, JXL_CODESTREAM_MAGIC) || hasBytesAt(header, JXL_CONTAINER_MAGIC),
  },
];

/** Bytes needed from the start of a file to identify every supported format. */
export const FORMAT_SNIFF_BYTES = 16;

/** The display label for a format (e.g. 'TIFF'), or the raw format if unknown. */
export function formatLabel(format: ImageFormat): string {
  return SIGNATURES.find((s) => s.format === format)?.label ?? format.toUpperCase();
}

/** The decode strategy for a format, or `'native'` as the safe default. */
export function decodeStrategyFor(format: ImageFormat): DecodeStrategy {
  return SIGNATURES.find((s) => s.format === format)?.strategy ?? 'native';
}

/**
 * The format label for the grid badge, or null if unknown.
 *
 * @param fileName Names the kind of RAW file, which the bytes alone often cannot.
 */
export function detectFormatLabel(header: Uint8Array, fileName = ''): string | null {
  const format = detectImageFormat(header, fileName);
  if (format === 'raw' && isRawFileName(fileName)) {
    return fileName.slice(fileName.lastIndexOf('.') + 1).toUpperCase();
  }
  return format ? formatLabel(format) : null;
}

/** Display names of the supported formats, in detection order. */
export const SUPPORTED_FORMAT_LABELS: readonly string[] = SIGNATURES.map(({ label }) => label);

/**
 * A file input's `accept` hint. Extensions are listed as well because most systems know no
 * MIME type for RAW or PSD files and would grey them out.
 */
export const PHOTO_FILE_ACCEPT = [
  ...SIGNATURES.map(({ mimeType }) => mimeType),
  ...['heic', 'heif', 'jxl', 'psd', 'tif', 'tiff', ...RAW_EXTENSIONS].map((ext) => `.${ext}`),
].join(',');

/**
 * Identifies an image format from the first bytes of a file.
 *
 * @param header Bytes from the start of the file. Fewer than
 *   {@link FORMAT_SNIFF_BYTES} is allowed; it simply may not match.
 * @param fileName Consulted only to tell a camera RAW file from a TIFF.
 * @returns The detected format, or `null` when no supported signature matches.
 */
export function detectImageFormat(header: Uint8Array, fileName = ''): ImageFormat | null {
  const format = SIGNATURES.find((signature) => signature.matches(header))?.format ?? null;
  return (format === null || format === 'tiff') && isRawFileName(fileName) ? 'raw' : format;
}
