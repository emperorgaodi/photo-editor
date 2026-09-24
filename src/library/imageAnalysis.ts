/**
 * Import-time image analysis (M6): a blur score and a perceptual hash, both
 * computed from a photo's small thumbnail so they are cheap and run where
 * thumbnails already decode pixels. Pure and framework-free (ARCHITECTURE §1) —
 * the caller supplies grayscale pixels; persistence lives in `db`.
 *
 * - Blur: variance of the Laplacian. Sharp images have strong edges → high
 *   variance; blurry ones are smooth → low variance. Below a threshold = blurry.
 * - Duplicates: an 8×8 difference hash (dHash). Near-identical photos differ in
 *   only a few bits; grouping by small Hamming distance stacks them.
 */

/** Side length of the dHash grid; the hash is `DHASH_SIZE²` bits. */
export const DHASH_SIZE = 8;

/**
 * Reduces RGBA pixel data to a Float32 grayscale plane (Rec.709 luma, 0..255).
 * The analysis functions all work on this plane so a photo is decoded once.
 */
export function toGrayscale(data: Uint8ClampedArray, width: number, height: number): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const r = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    gray[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return gray;
}

/**
 * Variance of the 3×3 Laplacian over the grayscale plane — the blur score.
 * Higher = sharper. Border pixels are skipped (no full neighbourhood). Returns 0
 * for images too small to have an interior.
 */
export function varianceOfLaplacian(gray: Float32Array, width: number, height: number): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      // 4-neighbour Laplacian kernel: [0 1 0; 1 -4 1; 0 1 0].
      const lap =
        (gray[i - 1] ?? 0) +
        (gray[i + 1] ?? 0) +
        (gray[i - width] ?? 0) +
        (gray[i + width] ?? 0) -
        4 * (gray[i] ?? 0);
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

/** Nearest-neighbour sample of the grayscale plane at a fractional grid cell. */
function sampleCell(
  gray: Float32Array,
  width: number,
  height: number,
  gx: number,
  gy: number,
  cols: number,
  rows: number,
): number {
  const sx = Math.min(width - 1, Math.floor(((gx + 0.5) / cols) * width));
  const sy = Math.min(height - 1, Math.floor(((gy + 0.5) / rows) * height));
  return gray[sy * width + sx] ?? 0;
}

/**
 * An 8×8 difference hash as a 16-char hex string (64 bits). Downsamples to a
 * `DHASH_SIZE × (DHASH_SIZE + 1)` grid and sets each bit where a cell is
 * brighter than its right neighbour — robust to scale, brightness and small
 * edits, so near-duplicates land within a few bits of each other.
 */
export function dHash(gray: Float32Array, width: number, height: number): string {
  const cols = DHASH_SIZE + 1;
  const rows = DHASH_SIZE;
  let bits = '';
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < DHASH_SIZE; x++) {
      const left = sampleCell(gray, width, height, x, y, cols, rows);
      const right = sampleCell(gray, width, height, x + 1, y, cols, rows);
      bits += left > right ? '1' : '0';
    }
  }
  // Pack the 64 bits into hex.
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/** Hamming distance between two equal-length hex hashes (differing bit count). */
export function hammingDistance(a: string, b: string): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let distance = 0;
  for (let i = 0; i < a.length; i++) {
    let diff = parseInt(a[i] ?? '0', 16) ^ parseInt(b[i] ?? '0', 16);
    while (diff) {
      distance += diff & 1;
      diff >>= 1;
    }
  }
  return distance;
}

/**
 * Groups ids whose dHashes are within `maxDistance` bits of each other into
 * stacks (transitive union-find). Items without a hash are never grouped.
 * Returns only groups of two or more, each a list of ids in input order.
 */
export function groupDuplicates(
  items: ReadonlyArray<{ id: string; dHash?: string }>,
  maxDistance: number,
): string[][] {
  const hashed = items.filter((it): it is { id: string; dHash: string } => Boolean(it.dHash));
  const parent = new Map<string, string>();
  hashed.forEach((it) => parent.set(it.id, it.id));

  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) ?? root;
    let cur = id;
    while (parent.get(cur) !== root) {
      const next = parent.get(cur) ?? root;
      parent.set(cur, root);
      cur = next;
    }
    return root;
  };
  const union = (a: string, b: string): void => {
    parent.set(find(a), find(b));
  };

  for (let i = 0; i < hashed.length; i++) {
    for (let j = i + 1; j < hashed.length; j++) {
      const a = hashed[i];
      const b = hashed[j];
      if (a && b && hammingDistance(a.dHash, b.dHash) <= maxDistance) union(a.id, b.id);
    }
  }

  const groups = new Map<string, string[]>();
  hashed.forEach((it) => {
    const root = find(it.id);
    const group = groups.get(root) ?? [];
    group.push(it.id);
    groups.set(root, group);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}
