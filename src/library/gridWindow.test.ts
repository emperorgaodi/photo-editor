// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { columnsFor, computeGridWindow } from '@/library/gridWindow';

describe('columnsFor', () => {
  it('fits whole tiles and never drops below one', () => {
    expect(columnsFor(1000, 200)).toBe(5);
    expect(columnsFor(150, 200)).toBe(1);
    expect(columnsFor(0, 200)).toBe(1);
  });
});

describe('computeGridWindow', () => {
  const base = {
    itemCount: 5000,
    containerWidth: 1000,
    viewportHeight: 600,
    tileWidth: 200,
    rowHeight: 180,
    overscanRows: 2,
  };

  it('renders only rows near the viewport, padded by spacers', () => {
    const win = computeGridWindow({ ...base, scrollTop: 0 });
    expect(win.columns).toBe(5);
    expect(win.startIndex).toBe(0);
    // ~4 visible rows + 2 overscan = 6 rows * 5 cols = 30 tiles, far below 5000.
    expect(win.endIndex).toBeLessThan(60);
    expect(win.topPad).toBe(0);
    expect(win.totalHeight).toBe(Math.ceil(5000 / 5) * 180);
    expect(win.bottomPad).toBeGreaterThan(0);
  });

  it('windows to the middle and pads above and below', () => {
    const win = computeGridWindow({ ...base, scrollTop: 18000 });
    expect(win.startIndex).toBeGreaterThan(0);
    expect(win.topPad).toBeGreaterThan(0);
    expect(win.bottomPad).toBeGreaterThan(0);
    expect(win.topPad + win.bottomPad).toBeLessThan(win.totalHeight);
  });

  it('handles an empty grid', () => {
    const win = computeGridWindow({ ...base, itemCount: 0, scrollTop: 0 });
    expect(win).toMatchObject({ startIndex: 0, endIndex: 0, topPad: 0, bottomPad: 0 });
  });

  it('clamps the last window to the item count', () => {
    const win = computeGridWindow({ ...base, itemCount: 7, scrollTop: 0 });
    expect(win.endIndex).toBe(7);
    expect(win.bottomPad).toBe(0);
  });
});
