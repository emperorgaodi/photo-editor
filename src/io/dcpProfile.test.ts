// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { parseDcp } from '@/io/dcpProfile';

// Build a minimal little-endian TIFF with a single IFD containing one or two
// ForwardMatrix SRATIONAL tags.
function buildDcp(matrices: { tag: number; values: number[] }[]): ArrayBuffer {
  // Layout:
  //   0: byte order 'II' (0x4949)
  //   2: magic 42
  //   4: IFD offset = 8
  //   8: entry count (2 bytes)
  //   10: entries (12 bytes each)
  //   10 + count*12: next IFD offset = 0
  //   then: rational data blocks

  const RATIONAL_BYTES = 9 * 8; // 9 × (int32 + int32)
  const entryCount = matrices.length;
  const ifdSize = 2 + entryCount * 12 + 4; // count + entries + next-IFD-ptr
  const headerSize = 8;
  const dataStart = headerSize + ifdSize;
  const totalSize = dataStart + entryCount * RATIONAL_BYTES;

  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);

  // TIFF header
  view.setUint16(0, 0x4949, true); // 'II'
  view.setUint16(2, 42, true); // magic
  view.setUint32(4, 8, true); // IFD at offset 8

  // IFD
  view.setUint16(8, entryCount, true);
  matrices.forEach(({ tag, values }, idx) => {
    const entryBase = 10 + idx * 12;
    const dataOffset = dataStart + idx * RATIONAL_BYTES;
    view.setUint16(entryBase, tag, true); // tag
    view.setUint16(entryBase + 2, 10, true); // SRATIONAL
    view.setUint32(entryBase + 4, 9, true); // count
    view.setUint32(entryBase + 8, dataOffset, true); // data offset

    values.forEach((v, j) => {
      const num = Math.round(v * 10000);
      view.setInt32(dataOffset + j * 8, num, true);
      view.setInt32(dataOffset + j * 8 + 4, 10000, true);
    });
  });
  // Next-IFD pointer = 0
  view.setUint32(10 + entryCount * 12, 0, true);

  return buf;
}

const IDENTITY_ROW_MAJOR = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const IDENTITY_COL_MAJOR = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

// Non-symmetric test matrix (row-major)
const TEST_MATRIX_ROW = [0.7, 0.2, 0.1, 0.05, 0.85, 0.1, 0.02, 0.08, 0.9];
// Transposed to column-major: col[c*3+r] = row[r*3+c]
const TEST_MATRIX_COL = new Float32Array([0.7, 0.05, 0.02, 0.2, 0.85, 0.08, 0.1, 0.1, 0.9]);

describe('parseDcp', () => {
  test('reads ForwardMatrix2 when present', () => {
    const buf = buildDcp([{ tag: 0xc6f5, values: TEST_MATRIX_ROW }]);
    const result = parseDcp(buf);
    expect(result.source).toBe(2);
    result.forwardMatrix.forEach((v, i) => {
      expect(v).toBeCloseTo(TEST_MATRIX_COL[i]!, 3);
    });
  });

  test('falls back to ForwardMatrix1 when Matrix2 absent', () => {
    const buf = buildDcp([{ tag: 0xc6f4, values: IDENTITY_ROW_MAJOR }]);
    const result = parseDcp(buf);
    expect(result.source).toBe(1);
    result.forwardMatrix.forEach((v, i) => {
      expect(v).toBeCloseTo(IDENTITY_COL_MAJOR[i]!, 3);
    });
  });

  test('blends both matrices when both are present', () => {
    const buf = buildDcp([
      { tag: 0xc6f4, values: IDENTITY_ROW_MAJOR },
      { tag: 0xc6f5, values: TEST_MATRIX_ROW },
    ]);
    const result = parseDcp(buf);
    expect(result.source).toBe('blended');
    const blendedRow = IDENTITY_ROW_MAJOR.map((v, i) => (v + TEST_MATRIX_ROW[i]!) / 2);
    const expectedCol = new Float32Array([
      blendedRow[0]!,
      blendedRow[3]!,
      blendedRow[6]!,
      blendedRow[1]!,
      blendedRow[4]!,
      blendedRow[7]!,
      blendedRow[2]!,
      blendedRow[5]!,
      blendedRow[8]!,
    ]);
    result.forwardMatrix.forEach((v, i) => {
      expect(v).toBeCloseTo(expectedCol[i]!, 3);
    });
  });

  test('throws when no ForwardMatrix tags found', () => {
    const buf = buildDcp([]);
    expect(() => parseDcp(buf)).toThrow('ForwardMatrix');
  });

  test('throws on invalid byte-order mark', () => {
    const buf = new ArrayBuffer(8);
    new DataView(buf).setUint16(0, 0xdead, true);
    expect(() => parseDcp(buf)).toThrow('byte-order');
  });
});
