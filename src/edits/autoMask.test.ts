// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { skyCoverage, subjectCoverage } from '@/edits/autoMask';

function image(
  width: number,
  height: number,
  paint: (x: number, y: number) => [number, number, number],
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe('autoMask', () => {
  test('sky covers the blue top half and not the dark ground', () => {
    const sample = image(20, 20, (_, y) => (y < 10 ? [120, 170, 240] : [40, 60, 30]));
    const cov = skyCoverage(sample);
    expect(cov[2 * 20 + 10]).toBeGreaterThan(0.9);
    expect(cov[17 * 20 + 10]).toBeLessThan(0.1);
  });

  test('subject covers a distinct central object and not the background', () => {
    const sample = image(30, 30, (x, y) =>
      x > 10 && x < 20 && y > 10 && y < 20 ? [220, 40, 40] : [60, 80, 60],
    );
    const cov = subjectCoverage(sample);
    expect(cov[15 * 30 + 15]).toBeGreaterThan(0.9);
    expect(cov[2 * 30 + 2]).toBeLessThan(0.1);
  });
});
