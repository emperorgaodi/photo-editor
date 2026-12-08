import { describe, expect, test } from 'vitest';
import {
  MAX_CANVAS_PIXELS,
  MM_PER_IN,
  PAPER_PRESETS,
  computeLayout,
  type PrintSettings,
} from '@/io/printLayout';

const noBorder = { unit: 'mm', uniform: true, top: 0, right: 0, bottom: 0, left: 0 } as const;

function settings(over: Partial<PrintSettings> = {}): PrintSettings {
  return {
    paper: { w: 4, h: 6 },
    orientation: 'auto',
    dpi: 300,
    border: noBorder,
    aspect: 'original',
    ...over,
  };
}

describe('computeLayout', () => {
  test('4x6 at 300 DPI with a landscape photo fills an 1800x1200 page', () => {
    const layout = computeLayout(settings(), 3000, 2000)!;
    expect([layout.canvasW, layout.canvasH]).toEqual([1800, 1200]);
    expect(layout.photoRect).toEqual({ x: 0, y: 0, w: 1800, h: 1200 });
    expect(layout.effectivePpi).toBeCloseTo(500);
    expect(layout.clamped).toBe(false);
  });

  test('percent border is a share of the paper short edge, photo centred', () => {
    const border = { ...noBorder, unit: 'percent', top: 10 } as const;
    const layout = computeLayout(settings({ border }), 2000, 3000)!;
    // 10% of 4in = 0.4in = 120px; area 3.2x5.2in, 2:3 photo fits width → 3.2x4.8in.
    expect(layout.photoRect).toEqual({ x: 120, y: 180, w: 960, h: 1440 });
  });

  test('per-side mm borders with fill crops the source to the remaining area', () => {
    const border = {
      unit: 'mm',
      uniform: false,
      top: MM_PER_IN,
      right: 0,
      bottom: 0,
      left: 0,
    } as const;
    const layout = computeLayout(settings({ border, aspect: 'fill' }), 3000, 2000)!;
    expect(layout.photoRect).toEqual({ x: 0, y: 300, w: 1800, h: 900 });
    expect(layout.cropRect).toEqual({ x: 0, y: 250, w: 3000, h: 1500 });
  });

  test('fixed ratio follows page orientation and centre-crops', () => {
    const layout = computeLayout(settings({ aspect: { w: 1, h: 1 } }), 2000, 3000)!;
    expect(layout.cropRect).toEqual({ x: 0, y: 500, w: 2000, h: 2000 });
    expect(layout.photoRect.w).toBe(layout.photoRect.h);
  });

  test('manual orientation overrides the photo', () => {
    const layout = computeLayout(settings({ orientation: 'portrait' }), 3000, 2000)!;
    expect([layout.canvasW, layout.canvasH]).toEqual([1200, 1800]);
  });

  test('huge pages lower the DPI to stay under the canvas limit', () => {
    const a3 = PAPER_PRESETS.find((p) => p.id === 'a3')!;
    const layout = computeLayout(settings({ paper: a3, dpi: 600 }), 3000, 2000)!;
    expect(layout.clamped).toBe(true);
    expect(layout.dpi).toBeLessThan(600);
    expect(layout.canvasW * layout.canvasH).toBeLessThanOrEqual(MAX_CANVAS_PIXELS);
  });

  test('scale shrinks the photo and keeps it centred', () => {
    // 3000x2000 landscape fills 1800x1200; at 50% it is 900x600, centred.
    const layout = computeLayout(settings({ scale: 50 }), 3000, 2000)!;
    expect(layout.photoRect).toEqual({ x: 450, y: 300, w: 900, h: 600 });
  });

  test('fill paper scaled below 100% keeps equal margins on all sides', () => {
    // 2000x2000 on 4x6 portrait, no border, 50% scale: photo 2x4in inset 1in all round.
    const layout = computeLayout(settings({ aspect: 'fill', scale: 50 }), 2000, 2000)!;
    expect(layout.photoRect).toEqual({ x: 300, y: 300, w: 600, h: 1200 });
    const right = layout.canvasW - (layout.photoRect.x + layout.photoRect.w);
    const bottom = layout.canvasH - (layout.photoRect.y + layout.photoRect.h);
    expect(right).toBe(layout.photoRect.x);
    expect(bottom).toBe(layout.photoRect.y);
  });

  test('borders that leave no room return null', () => {
    const border = { ...noBorder, unit: 'percent', top: 60 } as const;
    expect(computeLayout(settings({ border }), 3000, 2000)).toBeNull();
  });
});
