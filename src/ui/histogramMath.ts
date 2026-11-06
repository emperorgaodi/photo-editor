/**
 * Pure histogram maths: turn a downsampled sRGB image into per-channel counts.
 *
 * The GPU produces the pixels (`Renderer.readHistogramSample`); this only bins
 * them, so it stays testable without a GPU. Drawing lives in `Histogram.tsx`.
 * Named `histogramMath` (not `histogram`) so it never collides with the
 * `Histogram.tsx` component on case-insensitive filesystems.
 */

/** Number of intensity bins per channel, one per 8-bit level. */
export const HISTOGRAM_BINS = 256;

/** Per-channel counts, each array indexed 0..255 by intensity. */
export interface HistogramBins {
  readonly r: Uint32Array;
  readonly g: Uint32Array;
  readonly b: Uint32Array;
}

/**
 * Counts how many pixels fall in each 8-bit intensity level, per channel.
 * Alpha is ignored.
 *
 * @param image RGBA8 pixels, e.g. from `Renderer.readHistogramSample`.
 */
export function computeHistogram(image: ImageData): HistogramBins {
  const r = new Uint32Array(HISTOGRAM_BINS);
  const g = new Uint32Array(HISTOGRAM_BINS);
  const b = new Uint32Array(HISTOGRAM_BINS);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const ri = data[i] as number;
    const gi = data[i + 1] as number;
    const bi = data[i + 2] as number;
    r[ri] = (r[ri] ?? 0) + 1;
    g[gi] = (g[gi] ?? 0) + 1;
    b[bi] = (b[bi] ?? 0) + 1;
  }
  return { r, g, b };
}

/** The tallest single count across all channels, used to scale the drawing. */
export function peakCount({ r, g, b }: HistogramBins): number {
  let peak = 0;
  for (let i = 0; i < HISTOGRAM_BINS; i++) {
    peak = Math.max(peak, r[i] as number, g[i] as number, b[i] as number);
  }
  return peak;
}

/** Tone slider controlled by dragging at horizontal position `fx` (0–1) on the histogram. */
export type HistogramRegion = 'blacks' | 'shadows' | 'exposure' | 'highlights' | 'whites';

const REGIONS: ReadonlyArray<readonly [number, HistogramRegion, string]> = [
  [0.125, 'blacks', 'Blacks'],
  [0.375, 'shadows', 'Shadows'],
  [0.625, 'exposure', 'Exposure'],
  [0.875, 'highlights', 'Highlights'],
  [1, 'whites', 'Whites'],
];

export function histogramRegion(fx: number): {
  key: HistogramRegion;
  label: string;
  start: number;
  end: number;
} {
  const found = REGIONS.findIndex(([end]) => fx < end);
  const index = found < 0 ? REGIONS.length - 1 : found;
  const [end, key, label] = REGIONS[index]!;
  return { key, label, start: index === 0 ? 0 : REGIONS[index - 1]![0], end };
}
