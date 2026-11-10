/**
 * Heuristic Select Sky / Select Subject, used because no segmentation model ships
 * with the app (see src/ai/aiMask.ts for the ONNX path).
 * These heuristics are the sky mask and the fallback when the subject model cannot load.
 */

interface Sample {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** 3x3 box blur, repeated, to soften a hard 0/1 coverage edge. */
function soften(coverage: Float32Array, width: number, height: number, passes = 2): Float32Array {
  let src = coverage;
  for (let p = 0; p < passes; p++) {
    const out = new Float32Array(src.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let n = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            sum += src[yy * width + xx]!;
            n++;
          }
        }
        out[y * width + x] = sum / n;
      }
    }
    src = out;
  }
  return src;
}

/** Flood fill from `seeds` over pixels where `allowed` is true; returns 0/1 coverage. */
function flood(
  width: number,
  height: number,
  seeds: number[],
  allowed: (i: number) => boolean,
): Float32Array {
  const out = new Float32Array(width * height);
  const stack = seeds.filter(allowed);
  for (const s of stack) out[s] = 1;
  while (stack.length > 0) {
    const i = stack.pop()!;
    const x = i % width;
    const neighbours = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width];
    for (const n of neighbours) {
      if (n < 0 || n >= out.length || out[n] === 1 || !allowed(n)) continue;
      out[n] = 1;
      stack.push(n);
    }
  }
  return out;
}

const rgb = (s: Sample, i: number) =>
  [s.data[i * 4]! / 255, s.data[i * 4 + 1]! / 255, s.data[i * 4 + 2]! / 255] as const;

/** Sky: bright, blue-ish or near-neutral pixels connected to the top edge. */
export function skyCoverage(sample: Sample): Float32Array {
  const { width, height } = sample;
  const isSkyLike = (i: number) => {
    const [r, g, b] = rgb(sample, i);
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    return luma > 0.4 && (b >= r - 0.02 || spread < 0.08);
  };
  const top = Array.from({ length: width }, (_, x) => x);
  return soften(flood(width, height, top, isSkyLike), width, height);
}

/** Subject: pixels that differ from the frame's border colours, nearest the centre. */
export function subjectCoverage(sample: Sample): Float32Array {
  const { width, height } = sample;
  const border: number[] = [];
  const margin = Math.max(1, Math.round(Math.min(width, height) * 0.06));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < margin || y < margin || x >= width - margin || y >= height - margin)
        border.push(y * width + x);
    }
  }
  const mean = [0, 0, 0];
  for (const i of border) rgb(sample, i).forEach((c, k) => (mean[k]! += c / border.length));
  const distance = new Float32Array(width * height);
  let maxDistance = 1e-6;
  for (let i = 0; i < distance.length; i++) {
    const [r, g, b] = rgb(sample, i);
    distance[i] = Math.hypot(r - mean[0]!, g - mean[1]!, b - mean[2]!);
    maxDistance = Math.max(maxDistance, distance[i]!);
  }
  const threshold = maxDistance * 0.35;
  // Grow the foreground from the most distinct pixel near the centre.
  let seed = -1;
  let best = -Infinity;
  for (let y = Math.floor(height * 0.25); y < height * 0.75; y++) {
    for (let x = Math.floor(width * 0.25); x < width * 0.75; x++) {
      const i = y * width + x;
      if (distance[i]! > best) {
        best = distance[i]!;
        seed = i;
      }
    }
  }
  if (seed < 0 || best < threshold) return new Float32Array(width * height);
  return soften(
    flood(width, height, [seed], (i) => distance[i]! >= threshold),
    width,
    height,
  );
}
