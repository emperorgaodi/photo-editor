// @vitest-environment node
/**
 * Tests for the .cube 3D LUT parser: a well-formed 2³ LUT, domain bounds, and the
 * rejections (missing size, wrong entry count, 1D, non-numeric rows).
 */
import { describe, expect, it } from 'vitest';
import { CubeLutError, MAX_CUBE_SIZE, parseCubeLut } from '@/edits/cubeLut';

/** An identity 2³ LUT in .cube text (red axis fastest). */
const IDENTITY_2 = `# a comment
TITLE "identity"
LUT_3D_SIZE 2
0 0 0
1 0 0
0 1 0
1 1 0
0 0 1
1 0 1
0 1 1
1 1 1
`;

describe('parseCubeLut', () => {
  it('parses a valid 2³ LUT with defaults', () => {
    const lut = parseCubeLut(IDENTITY_2);
    expect(lut.size).toBe(2);
    expect(lut.data).toHaveLength(2 * 2 * 2 * 3);
    expect(lut.domainMin).toEqual([0, 0, 0]);
    expect(lut.domainMax).toEqual([1, 1, 1]);
    // Second entry (r=1,g=0,b=0) → red 1.
    expect(Array.from(lut.data.slice(3, 6))).toEqual([1, 0, 0]);
    // Last entry (1,1,1).
    expect(Array.from(lut.data.slice(21, 24))).toEqual([1, 1, 1]);
  });

  it('reads custom DOMAIN_MIN/MAX', () => {
    const lut = parseCubeLut(
      `LUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 2 2 2\n${'0 0 0\n'.repeat(8)}`,
    );
    expect(lut.domainMax).toEqual([2, 2, 2]);
  });

  it('throws when LUT_3D_SIZE is missing', () => {
    expect(() => parseCubeLut('0 0 0\n0 0 0\n')).toThrow(CubeLutError);
  });

  it('throws when the entry count does not match the size', () => {
    expect(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 1 1\n')).toThrow(/Expected 8 entries/);
  });

  it('rejects 1D LUTs', () => {
    expect(() => parseCubeLut('LUT_1D_SIZE 2\n0 0 0\n1 1 1\n')).toThrow(/1D LUTs/);
  });

  it('rejects a size above the cap', () => {
    expect(() => parseCubeLut(`LUT_3D_SIZE ${MAX_CUBE_SIZE + 1}\n`)).toThrow(CubeLutError);
  });

  it('rejects a non-numeric data row', () => {
    expect(() => parseCubeLut('LUT_3D_SIZE 2\nfoo bar baz\n')).toThrow(CubeLutError);
  });
});
