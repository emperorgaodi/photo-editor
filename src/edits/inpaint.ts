/**
 * On-device content-aware fill (PatchMatch inpainting). Removes a masked region
 * by synthesising it from patches found elsewhere in the same image — no model,
 * no network, pixels never leave the device. Pure and framework-free; the worker
 * feeds it `ImageData` + a mask and posts the result back.
 *
 * Algorithm (Barnes et al. PatchMatch, EM form):
 *  1. Seed the hole by inward diffusion so patch comparisons have values.
 *  2. Build a nearest-neighbour field (NNF): for each hole pixel, an offset to a
 *     similar patch, refined by propagation + randomised search.
 *  3. Reconstruct hole pixels by voting the matched patches back in.
 *  Repeat 2–3 (EM). Deterministic: the search RNG is seeded.
 *
 * Ceiling: single-scale, capped working resolution (caller downscales). Great for
 * blemishes, wires and small/medium objects; very large holes in strong texture
 * are the limit — a coarse-to-fine pyramid is the upgrade. ponytail: CPU only;
 * a WebGL/WGSL port is the perf follow-up.
 */

/** 1 marks a pixel to fill (the hole); 0 is known source. Length `width*height`. */
export type InpaintMask = Uint8Array;

/** Tunables for {@link inpaint}. Defaults suit a ~photo-thumbnail working size. */
export interface InpaintOptions {
  /** Patch half-size; the patch is `(2r+1)²`. Default 4 (9×9). */
  patchRadius?: number;
  /** EM passes (rebuild NNF, reconstruct). Default 4. */
  emIterations?: number;
  /** PatchMatch propagation/search passes per EM step. Default 4. */
  searchIterations?: number;
  /** Seed for the deterministic search RNG. Default 1. */
  seed?: number;
}

const DEFAULTS = { patchRadius: 4, emIterations: 4, searchIterations: 4, seed: 1 } as const;

/** A tiny deterministic PRNG (mulberry32) so fills are reproducible/testable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RGB working buffers plus geometry, extracted from the source ImageData. */
interface Work {
  width: number;
  height: number;
  /** RGB, length width*height*3, mutated during reconstruction. */
  rgb: Float32Array;
  /** 1 = hole. */
  mask: Uint8Array;
}

/** Copies the RGB channels out of `image`, dropping alpha. */
function toWork(image: ImageData, mask: InpaintMask): Work {
  const { width, height, data } = image;
  const rgb = new Float32Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = data[i * 4] ?? 0;
    rgb[i * 3 + 1] = data[i * 4 + 1] ?? 0;
    rgb[i * 3 + 2] = data[i * 4 + 2] ?? 0;
  }
  return { width, height, rgb, mask: Uint8Array.from(mask) };
}

/**
 * Seeds hole pixels by repeatedly averaging known neighbours inward, so the NNF
 * search starts from plausible colours instead of black. Peels from the hole
 * boundary toward its centre.
 */
function diffuseSeed(work: Work): void {
  const { width, height, rgb } = work;
  const filled = Uint8Array.from(work.mask, (m) => (m ? 0 : 1));
  let remaining = 0;
  for (let i = 0; i < width * height; i++) if (!filled[i]) remaining++;

  while (remaining > 0) {
    let progressed = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        if (filled[p]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
            const q = ny * width + nx;
            if (!filled[q]) continue;
            r += rgb[q * 3] ?? 0;
            g += rgb[q * 3 + 1] ?? 0;
            b += rgb[q * 3 + 2] ?? 0;
            n++;
          }
        }
        if (n > 0) {
          rgb[p * 3] = r / n;
          rgb[p * 3 + 1] = g / n;
          rgb[p * 3 + 2] = b / n;
          filled[p] = 1;
          remaining--;
          progressed++;
        }
      }
    }
    if (progressed === 0) break; // isolated hole with no known pixels at all
  }
}

/** Sum of squared RGB differences between the patch at (ax,ay) and (bx,by). */
function patchDistance(
  work: Work,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
): number {
  const { width, height, rgb } = work;
  let sum = 0;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const axx = Math.min(width - 1, Math.max(0, ax + dx));
      const ayy = Math.min(height - 1, Math.max(0, ay + dy));
      const bxx = Math.min(width - 1, Math.max(0, bx + dx));
      const byy = Math.min(height - 1, Math.max(0, by + dy));
      const a = (ayy * width + axx) * 3;
      const b = (byy * width + bxx) * 3;
      const dr = (rgb[a] ?? 0) - (rgb[b] ?? 0);
      const dg = (rgb[a + 1] ?? 0) - (rgb[b + 1] ?? 0);
      const db = (rgb[a + 2] ?? 0) - (rgb[b + 2] ?? 0);
      sum += dr * dr + dg * dg + db * db;
    }
  }
  return sum;
}

/** True when the patch centred at (x,y) contains no hole pixel (a valid source). */
function isValidSource(work: Work, x: number, y: number, r: number): boolean {
  const { width, height, mask } = work;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (mask[ny * width + nx]) return false;
    }
  }
  return true;
}

/**
 * Fills the masked region of `image` with content synthesised from the rest of
 * the image, returning a new `ImageData` (the input is not mutated). A mask with
 * no holes (or no valid source) returns a copy unchanged.
 */
export function inpaint(
  image: ImageData,
  mask: InpaintMask,
  options: InpaintOptions = {},
): ImageData {
  const r = options.patchRadius ?? DEFAULTS.patchRadius;
  const emIterations = options.emIterations ?? DEFAULTS.emIterations;
  const searchIterations = options.searchIterations ?? DEFAULTS.searchIterations;
  const rng = mulberry32(options.seed ?? DEFAULTS.seed);

  const work = toWork(image, mask);
  const { width, height } = work;

  // Indices of hole pixels and of valid source-patch centres.
  const holes: number[] = [];
  const sources: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (work.mask[p]) holes.push(p);
      else if (isValidSource(work, x, y, r)) sources.push(p);
    }
  }

  if (holes.length === 0 || sources.length === 0) {
    return new ImageData(Uint8ClampedArray.from(image.data), width, height);
  }

  diffuseSeed(work);

  // NNF: for each hole pixel, the source patch centre it currently maps to.
  const nnfX = new Int32Array(width * height);
  const nnfY = new Int32Array(width * height);
  const pickSource = () => sources[Math.floor(rng() * sources.length)] ?? sources[0]!;
  for (const p of holes) {
    const s = pickSource();
    nnfX[p] = s % width;
    nnfY[p] = Math.floor(s / width);
  }

  for (let em = 0; em < emIterations; em++) {
    // --- PatchMatch: refine the NNF by propagation + random search. ---
    for (let iter = 0; iter < searchIterations; iter++) {
      const forward = iter % 2 === 0;
      for (let k = 0; k < holes.length; k++) {
        const idx = forward ? k : holes.length - 1 - k;
        const p = holes[idx]!;
        const px = p % width;
        const py = Math.floor(p / width);
        let bestX = nnfX[p]!;
        let bestY = nnfY[p]!;
        let bestD = patchDistance(work, px, py, bestX, bestY, r);

        // Propagate from the already-processed neighbour.
        const step = forward ? -1 : 1;
        for (const [nx, ny] of [
          [px + step, py],
          [px, py + step],
        ] as const) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const np = ny * width + nx;
          if (!work.mask[np]) continue;
          const cx = Math.min(width - 1, Math.max(0, (nnfX[np] ?? bestX) - step * (nx - px)));
          const cy = Math.min(height - 1, Math.max(0, (nnfY[np] ?? bestY) - step * (ny - py)));
          if (!isValidSource(work, cx, cy, r)) continue;
          const d = patchDistance(work, px, py, cx, cy, r);
          if (d < bestD) {
            bestD = d;
            bestX = cx;
            bestY = cy;
          }
        }

        // Random search: try a few random valid sources.
        for (let t = 0; t < 4; t++) {
          const s = pickSource();
          const cx = s % width;
          const cy = Math.floor(s / width);
          const d = patchDistance(work, px, py, cx, cy, r);
          if (d < bestD) {
            bestD = d;
            bestX = cx;
            bestY = cy;
          }
        }

        nnfX[p] = bestX;
        nnfY[p] = bestY;
      }
    }

    // --- Reconstruct: vote every matched patch back onto the holes. ---
    const accum = new Float32Array(width * height * 3);
    const weight = new Float32Array(width * height);
    for (const p of holes) {
      const px = p % width;
      const py = Math.floor(p / width);
      const sx = nnfX[p]!;
      const sy = nnfY[p]!;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const tx = px + dx;
          const ty = py + dy;
          if (tx < 0 || ty < 0 || tx >= width || ty >= height) continue;
          const tp = ty * width + tx;
          if (!work.mask[tp]) continue; // only rewrite hole pixels
          const scx = Math.min(width - 1, Math.max(0, sx + dx));
          const scy = Math.min(height - 1, Math.max(0, sy + dy));
          const s = (scy * width + scx) * 3;
          accum[tp * 3] = (accum[tp * 3] ?? 0) + (work.rgb[s] ?? 0);
          accum[tp * 3 + 1] = (accum[tp * 3 + 1] ?? 0) + (work.rgb[s + 1] ?? 0);
          accum[tp * 3 + 2] = (accum[tp * 3 + 2] ?? 0) + (work.rgb[s + 2] ?? 0);
          weight[tp] = (weight[tp] ?? 0) + 1;
        }
      }
    }
    for (const p of holes) {
      const w = weight[p] ?? 0;
      if (w <= 0) continue;
      work.rgb[p * 3] = (accum[p * 3] ?? 0) / w;
      work.rgb[p * 3 + 1] = (accum[p * 3 + 1] ?? 0) / w;
      work.rgb[p * 3 + 2] = (accum[p * 3 + 2] ?? 0) / w;
    }
  }

  // Write the filled RGB back over the original, keeping non-hole pixels exact.
  const out = new Uint8ClampedArray(image.data);
  for (const p of holes) {
    out[p * 4] = work.rgb[p * 3] ?? 0;
    out[p * 4 + 1] = work.rgb[p * 3 + 1] ?? 0;
    out[p * 4 + 2] = work.rgb[p * 3 + 2] ?? 0;
    out[p * 4 + 3] = 255;
  }
  return new ImageData(out, width, height);
}
