/**
 * DCP (DNG Camera Profile) parser — issue #65. Not offered in the UI yet: `decodeRaw` returns
 * sRGB, and a ForwardMatrix is only right on camera-native colour (LibRaw `outputColor: 0`).
 *
 * DCP files are TIFF-encoded. We only need the ForwardMatrix tags to build
 * the camera-to-XYZ_D50 transform that feeds the existing cameraMatrix pass.
 *
 * ForwardMatrix1: TIFF tag 50964 (0xC6F4) — illuminant 1 (usually standard A / tungsten)
 * ForwardMatrix2: TIFF tag 50965 (0xC6F5) — illuminant 2 (usually D65 / daylight)
 *
 * Each matrix is stored as 9 SRATIONAL values (row-major).
 * The shader expects column-major Float32Array(9), so we transpose on read.
 */

const TAG_FORWARD_MATRIX_1 = 0xc6f4;
const TAG_FORWARD_MATRIX_2 = 0xc6f5;

// TIFF type codes
const TYPE_RATIONAL = 5;
const TYPE_SRATIONAL = 10;

export interface DcpProfile {
  /** Column-major Float32Array(9) for the cameraMatrix GLSL pass. */
  forwardMatrix: Float32Array;
  /** Which illuminant matrix was used: 1, 2, or 'blended'. */
  source: 1 | 2 | 'blended';
}

/**
 * Parse a DCP binary buffer and return the forward matrix.
 *
 * Prefers ForwardMatrix2 (D65) when present; falls back to ForwardMatrix1.
 * If both are present they are averaged (equal-weight blend) as a neutral
 * starting point — callers can implement illuminant-weighted blending later.
 *
 * Throws if neither tag is found.
 */
export function parseDcp(buffer: ArrayBuffer): DcpProfile {
  const view = new DataView(buffer);
  const littleEndian = readByteOrder(view);

  // Validate TIFF magic
  const magic = view.getUint16(2, littleEndian);
  if (magic !== 42) throw new Error('Not a valid TIFF/DCP file');

  const ifdOffset = view.getUint32(4, littleEndian);
  const tags = readIfd(view, ifdOffset, littleEndian);

  const m1 = tags.get(TAG_FORWARD_MATRIX_1);
  const m2 = tags.get(TAG_FORWARD_MATRIX_2);

  if (!m1 && !m2) {
    throw new Error('DCP file contains no ForwardMatrix tags');
  }

  let rowMajor: number[];
  let source: DcpProfile['source'];

  if (m1 && m2) {
    // Average the two illuminant matrices as a neutral blend
    rowMajor = m1.map((v, i) => (v + m2[i]!) / 2);
    source = 'blended';
  } else if (m2) {
    rowMajor = m2;
    source = 2;
  } else {
    rowMajor = m1!;
    source = 1;
  }

  return { forwardMatrix: toColumnMajor(rowMajor), source };
}

// ---------------------------------------------------------------------------

function readByteOrder(view: DataView): boolean {
  const mark = view.getUint16(0, true);
  if (mark === 0x4949) return true; // 'II' little-endian
  if (mark === 0x4d4d) return false; // 'MM' big-endian
  throw new Error('Invalid TIFF byte-order mark');
}

function readIfd(view: DataView, offset: number, le: boolean): Map<number, number[]> {
  const tags = new Map<number, number[]>();
  const count = view.getUint16(offset, le);
  for (let i = 0; i < count; i++) {
    const base = offset + 2 + i * 12;
    const tag = view.getUint16(base, le);
    const type = view.getUint16(base + 2, le);
    const valCount = view.getUint32(base + 4, le);

    if (tag !== TAG_FORWARD_MATRIX_1 && tag !== TAG_FORWARD_MATRIX_2) continue;
    if (type !== TYPE_RATIONAL && type !== TYPE_SRATIONAL) continue;
    if (valCount !== 9) continue;

    const bytesPerVal = 8; // rational = 2 × uint32
    const totalBytes = valCount * bytesPerVal;
    // Value/offset field: if data fits in 4 bytes it's inline, otherwise it's an offset.
    const dataOffset = totalBytes > 4 ? view.getUint32(base + 8, le) : base + 8;

    const values: number[] = [];
    for (let j = 0; j < 9; j++) {
      const pos = dataOffset + j * 8;
      if (type === TYPE_SRATIONAL) {
        const num = view.getInt32(pos, le);
        const den = view.getInt32(pos + 4, le);
        values.push(den !== 0 ? num / den : 0);
      } else {
        const num = view.getUint32(pos, le);
        const den = view.getUint32(pos + 4, le);
        values.push(den !== 0 ? num / den : 0);
      }
    }
    tags.set(tag, values);
  }
  return tags;
}

/** Transpose row-major 3×3 to column-major for GLSL mat3. */
function toColumnMajor(rowMajor: number[]): Float32Array {
  // rowMajor[r*3+c] → col[c*3+r]
  return new Float32Array([
    rowMajor[0]!,
    rowMajor[3]!,
    rowMajor[6]!,
    rowMajor[1]!,
    rowMajor[4]!,
    rowMajor[7]!,
    rowMajor[2]!,
    rowMajor[5]!,
    rowMajor[8]!,
  ]);
}
