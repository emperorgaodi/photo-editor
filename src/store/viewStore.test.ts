// @vitest-environment node
import { beforeEach, describe, expect, test } from 'vitest';
import { fittedView } from '@/engine/view';
import { INITIAL_VIEW, useViewStore } from '@/store/viewStore';

const VIEWPORT = { width: 1000, height: 800 };
const IMAGE = { width: 6000, height: 4000 };
const state = () => useViewStore.getState();

beforeEach(() => {
  useViewStore.setState({ viewport: { width: 0, height: 0 }, image: null, view: INITIAL_VIEW });
});

describe('viewStore', () => {
  test('fits a newly loaded photo', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);
    expect(state().view).toEqual(fittedView(VIEWPORT, IMAGE));
  });

  test('ignores zoom and pan until a photo is loaded', () => {
    state().setViewportSize(VIEWPORT);
    state().zoomAt(4, { x: 10, y: 10 });
    state().panBy({ x: 50, y: 50 });
    state().toggleFitOneToOne();
    expect(state().view).toBe(INITIAL_VIEW);
  });

  test('re-fits on resize while in fit mode', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);

    state().setViewportSize({ width: 500, height: 500 });

    expect(state().view).toEqual(fittedView({ width: 500, height: 500 }, IMAGE));
  });

  test('keeps a manual view on resize instead of snapping back to fit', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);
    state().toggleFitOneToOne();

    state().setViewportSize({ width: 500, height: 500 });

    expect(state().view.zoom).toBe(1);
    expect(state().view.mode).toBe('manual');
  });

  test('Z-style toggle goes to 100% and back to fit', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);

    state().toggleFitOneToOne();
    expect(state().view.zoom).toBe(1);

    state().toggleFitOneToOne();
    expect(state().view).toEqual(fittedView(VIEWPORT, IMAGE));
  });

  test('pinch applies both the zoom and the pan', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);
    const before = state().view;

    state().pinch({ factor: 2, anchor: { x: 500, y: 400 }, pan: { x: 30, y: 0 } });

    expect(state().view.zoom).toBeCloseTo(before.zoom * 2);
    expect(state().view.center.x).toBeLessThan(before.center.x);
  });

  test('clearing the photo resets the view', () => {
    state().setViewportSize(VIEWPORT);
    state().setImageSize(IMAGE);
    state().toggleFitOneToOne();

    state().setImageSize(null);

    expect(state().image).toBeNull();
    expect(state().view).toBe(INITIAL_VIEW);
  });
});
