/**
 * Parser for Adobe/IRIDAS `.cube` 3D LUT files. Pure and framework-free
 * (ARCHITECTURE §1); the GPU upload and sampling live in `engine/lut3d.ts`.
 *
 * A `.cube` file is a text list: optional `TITLE`, a `LUT_3D_SIZE N`, optional
 * `DOMAIN_MIN`/`DOMAIN_MAX`, then N³ `r g b` triples with the RED axis varying
 * fastest, then green, then blue. Only 3D LUTs are supported (1D is rejected).
 */

/** A parsed 3D LUT ready to upload as an N×N×N RGB texture. */
export interface CubeLut {
  /** Edge length N of the cube (entries = N³). */
  size: number;
  /** N³×3 RGB samples, red axis fastest: index ((b*N + g)*N + r)*3. */
  data: Float32Array;
  /** Lower input bound per channel (usually [0,0,0]). */
  domainMin: [number, number, number];
  /** Upper input bound per channel (usually [1,1,1]). */
  domainMax: [number, number, number];
}

/** Largest cube edge accepted, to bound memory (64³×3 floats ≈ 3 MB). */
export const MAX_CUBE_SIZE = 64;

/** Thrown when a `.cube` file is malformed or unsupported. */
export class CubeLutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CubeLutError';
  }
}

function triple(parts: string[], label: string): [number, number, number] {
  const nums = parts.map(Number);
  if (nums.length !== 3 || nums.some((n) => !Number.isFinite(n))) {
    throw new CubeLutError(`${label} needs three numbers.`);
  }
  return [nums[0]!, nums[1]!, nums[2]!];
}

/**
 * Parses `.cube` text into a `CubeLut`.
 *
 * @throws {CubeLutError} If the text is not a valid, supported 3D LUT.
 */
export function parseCubeLut(text: string): CubeLut {
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const samples: number[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const keyword = parts[0]!.toUpperCase();

    if (keyword === 'TITLE') continue;
    if (keyword === 'LUT_1D_SIZE') {
      throw new CubeLutError('1D LUTs are not supported; use a 3D .cube LUT.');
    }
    if (keyword === 'LUT_3D_SIZE') {
      size = Number(parts[1]);
      if (!Number.isInteger(size) || size < 2 || size > MAX_CUBE_SIZE) {
        throw new CubeLutError(`LUT_3D_SIZE must be an integer 2..${MAX_CUBE_SIZE}.`);
      }
      continue;
    }
    if (keyword === 'DOMAIN_MIN') {
      domainMin = triple(parts.slice(1), 'DOMAIN_MIN');
      continue;
    }
    if (keyword === 'DOMAIN_MAX') {
      domainMax = triple(parts.slice(1), 'DOMAIN_MAX');
      continue;
    }
    // Otherwise it must be a data row of three floats.
    const [r, g, b] = triple(parts, 'A LUT data row');
    samples.push(r, g, b);
  }

  if (size === 0) throw new CubeLutError('Missing LUT_3D_SIZE.');
  const expected = size * size * size * 3;
  if (samples.length !== expected) {
    throw new CubeLutError(
      `Expected ${expected / 3} entries for a ${size}³ LUT, got ${samples.length / 3}.`,
    );
  }

  return { size, data: new Float32Array(samples), domainMin, domainMax };
}
