/**
 * Minimal uncompressed 16-bit RGB TIFF encoder.
 *
 * Converts 8-bit RGBA ImageData (from the GPU readback) to a TIFF file with
 * 16-bit channels by scaling each 8-bit value with `v * 257`, which maps
 * [0,255] exactly onto [0,65535] without rounding. Alpha is dropped — TIFF
 * viewers expect 3-channel RGB for a photographic file.
 *
 * The output is little-endian (II) with a single IFD and a single strip
 * containing all rows, which is the simplest valid form most apps accept.
 */

const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

/** Writes one 12-byte IFD entry at `pos` in `view`, returns pos+12. */
function writeEntry(
  view: DataView,
  pos: number,
  tag: number,
  type: number,
  count: number,
  valueOrOffset: number,
): number {
  view.setUint16(pos, tag, true);
  view.setUint16(pos + 2, type, true);
  view.setUint32(pos + 4, count, true);
  view.setUint32(pos + 8, valueOrOffset, true);
  return pos + 12;
}

/**
 * Encodes `image` as an uncompressed 16-bit RGB TIFF.
 *
 * @throws {RangeError} If the image dimensions are zero.
 */
export function encodeTiff(image: ImageData): Uint8Array {
  const { width, height, data } = image;
  if (width === 0 || height === 0) throw new RangeError('Image must have non-zero dimensions');

  const NUM_ENTRIES = 12;
  // Header (8) + IFD count (2) + entries (12 each) + next-IFD ptr (4)
  const ifdEnd = 8 + 2 + NUM_ENTRIES * 12 + 4;

  // Extra data referenced by IFD entries that don't fit in the 4-byte inline field
  const bpsOffset = ifdEnd;           // BitsPerSample: 3 × SHORT = 6 bytes
  const xresOffset = bpsOffset + 6;   // XResolution:   RATIONAL = 8 bytes
  const yresOffset = xresOffset + 8;  // YResolution:   RATIONAL = 8 bytes
  const pixelOffset = yresOffset + 8;
  const pixelBytes = width * height * 6; // 3 channels × 2 bytes

  const buf = new ArrayBuffer(pixelOffset + pixelBytes);
  const view = new DataView(buf);

  // Header: 'II' (little-endian) + magic 42 + IFD offset
  view.setUint8(0, 0x49);
  view.setUint8(1, 0x49);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);

  // IFD
  view.setUint16(8, NUM_ENTRIES, true);
  let p = 10;
  p = writeEntry(view, p, 256, LONG,     1, width);
  p = writeEntry(view, p, 257, LONG,     1, height);
  p = writeEntry(view, p, 258, SHORT,    3, bpsOffset);    // BitsPerSample → extra
  p = writeEntry(view, p, 259, SHORT,    1, 1);            // Compression: none
  p = writeEntry(view, p, 262, SHORT,    1, 2);            // PhotometricInterp: RGB
  p = writeEntry(view, p, 273, LONG,     1, pixelOffset);  // StripOffsets
  p = writeEntry(view, p, 277, SHORT,    1, 3);            // SamplesPerPixel
  p = writeEntry(view, p, 278, LONG,     1, height);       // RowsPerStrip: all rows
  p = writeEntry(view, p, 279, LONG,     1, pixelBytes);   // StripByteCounts
  p = writeEntry(view, p, 282, RATIONAL, 1, xresOffset);   // XResolution → extra
  p = writeEntry(view, p, 283, RATIONAL, 1, yresOffset);   // YResolution → extra
  p = writeEntry(view, p, 296, SHORT,    1, 2);            // ResolutionUnit: inch
  view.setUint32(p, 0, true); // no next IFD

  // Extra data
  // BitsPerSample: 16, 16, 16
  view.setUint16(bpsOffset,     16, true);
  view.setUint16(bpsOffset + 2, 16, true);
  view.setUint16(bpsOffset + 4, 16, true);
  // XResolution: 72/1
  view.setUint32(xresOffset,      72, true);
  view.setUint32(xresOffset + 4,   1, true);
  // YResolution: 72/1
  view.setUint32(yresOffset,      72, true);
  view.setUint32(yresOffset + 4,   1, true);

  // Pixel data: RGBA8 → RGB16 (scale 0-255 → 0-65535 via ×257, which is exact)
  let out = pixelOffset;
  for (let i = 0; i < data.length; i += 4) {
    view.setUint16(out,     data[i]!       * 257, true); out += 2;
    view.setUint16(out,     data[i + 1]!   * 257, true); out += 2;
    view.setUint16(out,     data[i + 2]!   * 257, true); out += 2;
  }

  return new Uint8Array(buf);
}
