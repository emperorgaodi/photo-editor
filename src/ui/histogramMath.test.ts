// @vitest-environment node
/**
 * Histogram binning tests. Pure maths, so no DOM or GPU is needed; we build a
 * plain {data,width,height} stand-in to stay in Node.
 */
import { describe, expect, test } from 'vitest';
import { computeHistogram, HISTOGRAM_BINS, histogramRegion, peakCount } from '@/ui/histogramMath';

/** A minimal ImageData stand-in from a flat RGBA array. */
function image(rgba: number[]): ImageData {
  return { data: new Uint8ClampedArray(rgba), width: rgba.length / 4, height: 1 } as ImageData;
}

/** Fills `count` opaque pixels of one grey level. */
function greyPixels(level: number, count: number): number[] {
  return Array.from({ length: count * 4 }, (_, i) => (i % 4 === 3 ? 255 : level));
}

describe('computeHistogram', () => {
  test('a pure-white image is a single spike at 255 (acceptance criterion)', () => {
    const bins = computeHistogram(image(greyPixels(255, 16)));

    expect(bins.r[255]).toBe(16);
    expect(bins.g[255]).toBe(16);
    expect(bins.b[255]).toBe(16);
    expect(bins.r.reduce((sum, n) => sum + n, 0)).toBe(16); // nothing in any other bin
  });

  test('a pure-black image is a single spike at 0', () => {
    const bins = computeHistogram(image(greyPixels(0, 9)));
    expect(bins.r[0]).toBe(9);
    expect(peakCount(bins)).toBe(9);
  });

  test('counts each channel independently', () => {
    const bins = computeHistogram(image([10, 20, 30, 255]));
    expect(bins.r[10]).toBe(1);
    expect(bins.g[20]).toBe(1);
    expect(bins.b[30]).toBe(1);
    expect(bins.r[20]).toBe(0);
  });

  test('has one bin per 8-bit level and ignores alpha', () => {
    const bins = computeHistogram(image([128, 128, 128, 0]));
    expect(bins.r).toHaveLength(HISTOGRAM_BINS);
    expect(bins.r[128]).toBe(1); // counted despite alpha 0
  });

  test('peakCount returns the tallest count across channels', () => {
    const bins = computeHistogram(image([...greyPixels(100, 3), 100, 200, 100, 255]));
    // level 100: R has 4; level 200: G has 1 → peak is 4.
    expect(peakCount(bins)).toBe(4);
  });
});

describe('histogramRegion', () => {
  test('maps horizontal position to the Lightroom tone regions', () => {
    expect(histogramRegion(0).key).toBe('blacks');
    expect(histogramRegion(0.2).key).toBe('shadows');
    expect(histogramRegion(0.5).key).toBe('exposure');
    expect(histogramRegion(0.8).key).toBe('highlights');
    expect(histogramRegion(1).key).toBe('whites');
  });
});
