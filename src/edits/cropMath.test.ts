// @vitest-environment node
/**
 * Crop-rectangle maths: corner drags, moves, clamping and the minimum size.
 */
import { describe, expect, test } from 'vitest';
import { FULL_CROP } from '@/edits/geometry';
import {
  applyAspectRatio,
  clampCrop,
  dragCorner,
  dragCornerLocked,
  MIN_CROP_SIZE,
  moveCrop,
} from '@/edits/cropMath';

/** Pixel aspect of a crop given the source image's aspect. */
const pixelAspect = (crop: { width: number; height: number }, imageAspect: number): number =>
  (crop.width * imageAspect) / crop.height;

describe('dragCorner', () => {
  test('the south-east corner grows or shrinks from the top-left anchor', () => {
    const result = dragCorner({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, 'se', -0.1, -0.2);
    expect(result.x).toBeCloseTo(0.2, 6);
    expect(result.y).toBeCloseTo(0.2, 6);
    expect(result.width).toBeCloseTo(0.5, 6);
    expect(result.height).toBeCloseTo(0.4, 6);
  });

  test('the north-west corner moves the top-left, keeping the bottom-right fixed', () => {
    const result = dragCorner({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, 'nw', 0.1, 0.1);
    expect(result.x).toBeCloseTo(0.3, 6);
    expect(result.y).toBeCloseTo(0.3, 6);
    expect(result.x + result.width).toBeCloseTo(0.8, 6);
  });

  test('cannot shrink below the minimum size', () => {
    const result = dragCorner({ x: 0, y: 0, width: 1, height: 1 }, 'se', -1, -1);
    expect(result.width).toBeCloseTo(MIN_CROP_SIZE, 6);
    expect(result.height).toBeCloseTo(MIN_CROP_SIZE, 6);
  });

  test('cannot drag a corner outside the frame', () => {
    const result = dragCorner({ x: 0.5, y: 0.5, width: 0.4, height: 0.4 }, 'se', 1, 1);
    expect(result.x + result.width).toBeLessThanOrEqual(1);
    expect(result.y + result.height).toBeLessThanOrEqual(1);
  });
});

describe('moveCrop', () => {
  test('translates within the frame', () => {
    const result = moveCrop({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, 0.1, -0.1);
    expect(result.x).toBeCloseTo(0.3, 6);
    expect(result.y).toBeCloseTo(0.1, 6);
    expect(result.width).toBe(0.5);
  });

  test('stops at the frame edge instead of leaving it', () => {
    const result = moveCrop({ x: 0.6, y: 0.6, width: 0.5, height: 0.5 }, 1, 1);
    expect(result.x).toBeCloseTo(0.5, 6);
    expect(result.y).toBeCloseTo(0.5, 6);
  });
});

describe('applyAspectRatio', () => {
  test('a square ratio on a landscape image gives a centred square crop', () => {
    // 2:1 image; a 1:1 pixel crop needs normalised width/height = 0.5.
    const result = applyAspectRatio(FULL_CROP, 1, 2);
    expect(pixelAspect(result, 2)).toBeCloseTo(1, 6);
    expect(result.width).toBeLessThanOrEqual(1);
    expect(result.height).toBeCloseTo(1, 6);
    // Centred.
    expect(result.x + result.width / 2).toBeCloseTo(0.5, 6);
    expect(result.y + result.height / 2).toBeCloseTo(0.5, 6);
  });

  test('hits the exact pixel ratio for 16:9 on a 3:2 image', () => {
    const result = applyAspectRatio(FULL_CROP, 16 / 9, 3 / 2);
    expect(pixelAspect(result, 3 / 2)).toBeCloseTo(16 / 9, 5);
  });

  test('stays inside the frame', () => {
    const result = applyAspectRatio(FULL_CROP, 16 / 9, 1);
    expect(result.x).toBeGreaterThanOrEqual(0);
    expect(result.y).toBeGreaterThanOrEqual(0);
    expect(result.x + result.width).toBeLessThanOrEqual(1 + 1e-9);
    expect(result.y + result.height).toBeLessThanOrEqual(1 + 1e-9);
  });

  test('a free ratio (<= 0) leaves the crop unchanged', () => {
    const crop = { x: 0.1, y: 0.2, width: 0.5, height: 0.3 };
    expect(applyAspectRatio(crop, 0, 1.5)).toEqual(crop);
  });
});

describe('clampCrop', () => {
  test('leaves a valid rectangle untouched', () => {
    expect(clampCrop(FULL_CROP)).toEqual(FULL_CROP);
  });

  test('pulls an out-of-bounds rectangle back inside', () => {
    const result = clampCrop({ x: -0.2, y: 0.9, width: 1.5, height: 0.5 });
    expect(result.x).toBe(0);
    expect(result.width).toBe(1);
    expect(result.y + result.height).toBeLessThanOrEqual(1);
  });
});

describe('dragCornerLocked', () => {
  test('keeps the ratio and the opposite corner while dragging', () => {
    const crop = { x: 0.2, y: 0.2, width: 0.4, height: 0.4 };
    const next = dragCornerLocked(crop, 'se', 0.2, 0, 1);
    expect(next.x).toBeCloseTo(0.2);
    expect(next.y).toBeCloseTo(0.2);
    expect(next.width).toBeCloseTo(next.height);
    expect(next.width).toBeCloseTo(0.6);
  });

  test('shrinks to stay inside the frame', () => {
    const next = dragCornerLocked({ x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, 'se', 0.5, 0, 1);
    expect(next.x + next.width).toBeLessThanOrEqual(1 + 1e-9);
    expect(next.y + next.height).toBeLessThanOrEqual(1 + 1e-9);
    expect(next.width).toBeCloseTo(next.height);
  });
});
