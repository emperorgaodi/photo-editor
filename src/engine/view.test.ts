// @vitest-environment node
import { describe, expect, test } from 'vitest';
import {
  clampView,
  fittedView,
  fitZoom,
  imagePointAt,
  MAX_ZOOM,
  panBy,
  pinchStep,
  snapToPixelGrid,
  toggleFitOneToOne,
  uvTransform,
  wheelZoomFactor,
  zoomAt,
  zoomTo,
  type View,
} from '@/engine/view';

const VIEWPORT = { width: 1000, height: 800 };
const LANDSCAPE = { width: 6000, height: 4000 };

describe('fitZoom / fittedView', () => {
  test('fits the limiting dimension', () => {
    expect(fitZoom(VIEWPORT, LANDSCAPE)).toBeCloseTo(1000 / 6000);
    expect(fitZoom(VIEWPORT, { width: 4000, height: 6000 })).toBeCloseTo(800 / 6000);
  });

  test('returns 1 rather than dividing by zero for empty sizes', () => {
    expect(fitZoom({ width: 0, height: 0 }, LANDSCAPE)).toBe(1);
    expect(fitZoom(VIEWPORT, { width: 0, height: 10 })).toBe(1);
  });

  test('centres the image in fit mode', () => {
    expect(fittedView(VIEWPORT, LANDSCAPE)).toEqual({
      zoom: 1000 / 6000,
      center: { x: 0.5, y: 0.5 },
      mode: 'fit',
    });
  });
});

describe('zoomTo / zoomAt', () => {
  test('keeps the image point under the anchor fixed on screen', () => {
    const start = fittedView(VIEWPORT, LANDSCAPE);
    const anchor = { x: 250, y: 600 };
    const before = imagePointAt(start, anchor, VIEWPORT, LANDSCAPE);

    const zoomed = zoomAt(start, 3, anchor, VIEWPORT, LANDSCAPE);

    const after = imagePointAt(zoomed, anchor, VIEWPORT, LANDSCAPE);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(zoomed.mode).toBe('manual');
  });

  test('clamps to the maximum zoom', () => {
    const view = zoomTo(
      fittedView(VIEWPORT, LANDSCAPE),
      1000,
      { x: 500, y: 400 },
      VIEWPORT,
      LANDSCAPE,
    );
    expect(view.zoom).toBe(MAX_ZOOM);
  });

  test('never zooms out below half of fit', () => {
    const fitted = fittedView(VIEWPORT, LANDSCAPE);
    const view = zoomAt(fitted, 0.001, { x: 500, y: 400 }, VIEWPORT, LANDSCAPE);
    expect(view.zoom).toBeCloseTo(fitted.zoom / 2);
  });

  test('ignores non-positive factors', () => {
    const fitted = fittedView(VIEWPORT, LANDSCAPE);
    expect(zoomAt(fitted, 0, { x: 0, y: 0 }, VIEWPORT, LANDSCAPE)).toBe(fitted);
    expect(zoomAt(fitted, -2, { x: 0, y: 0 }, VIEWPORT, LANDSCAPE)).toBe(fitted);
  });
});

describe('panBy', () => {
  test('moves the image with the drag: dragging right shows content further left', () => {
    const view: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'manual' };
    const panned = panBy(view, { x: 600, y: 0 }, VIEWPORT, LANDSCAPE);
    expect(panned.center.x).toBeCloseTo(0.5 - 600 / 6000);
    expect(panned.center.y).toBe(0.5);
  });

  test('stops once the image edge reaches the viewport centre', () => {
    const view: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'manual' };
    expect(panBy(view, { x: 1e6, y: -1e6 }, VIEWPORT, LANDSCAPE).center).toEqual({ x: 0, y: 1 });
  });

  test('switches out of fit mode so a resize will not undo it', () => {
    expect(panBy(fittedView(VIEWPORT, LANDSCAPE), { x: 1, y: 0 }, VIEWPORT, LANDSCAPE).mode).toBe(
      'manual',
    );
  });
});

describe('toggleFitOneToOne', () => {
  test('goes from fit to exactly 100%', () => {
    const view = toggleFitOneToOne(fittedView(VIEWPORT, LANDSCAPE), VIEWPORT, LANDSCAPE);
    expect(view.zoom).toBe(1);
    expect(view.mode).toBe('manual');
  });

  test('zooms to 100% about the given anchor', () => {
    const fitted = fittedView(VIEWPORT, LANDSCAPE);
    const anchor = { x: 100, y: 100 };
    const target = imagePointAt(fitted, anchor, VIEWPORT, LANDSCAPE);

    const view = toggleFitOneToOne(fitted, VIEWPORT, LANDSCAPE, anchor);

    const after = imagePointAt(view, anchor, VIEWPORT, LANDSCAPE);
    // Pixel-grid snapping may move it by under one image pixel.
    expect(Math.abs(after.x - target.x) * LANDSCAPE.width).toBeLessThan(1);
    expect(Math.abs(after.y - target.y) * LANDSCAPE.height).toBeLessThan(1);
  });

  test('returns to fit from any manual view', () => {
    const manual: View = { zoom: 4, center: { x: 0.1, y: 0.9 }, mode: 'manual' };
    expect(toggleFitOneToOne(manual, VIEWPORT, LANDSCAPE)).toEqual(fittedView(VIEWPORT, LANDSCAPE));
  });
});

describe('snapToPixelGrid', () => {
  const leadingEdge = (view: View, viewportLength: number, imageLength: number) =>
    viewportLength / 2 - view.center.x * imageLength * view.zoom;

  test('puts the image edge on a whole device pixel at 100% with odd sizes', () => {
    const viewport = { width: 1001, height: 801 };
    const image = { width: 3001, height: 2001 };
    const view = snapToPixelGrid(
      { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'manual' },
      viewport,
      image,
    );
    const edge = leadingEdge(view, viewport.width, image.width);
    expect(Math.abs(edge - Math.round(edge))).toBeLessThan(1e-9);
  });

  test('leaves fractional zoom levels alone', () => {
    const view: View = { zoom: 0.37, center: { x: 0.5, y: 0.5 }, mode: 'manual' };
    expect(snapToPixelGrid(view, VIEWPORT, LANDSCAPE)).toBe(view);
  });
});

describe('uvTransform', () => {
  test('is the identity when a same-sized image is shown at 100% centred', () => {
    const image = { width: 1000, height: 800 };
    const view: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'manual' };
    expect(uvTransform(view, VIEWPORT, image)).toEqual([1, 1, 0, 0]);
  });

  test('at 100% one canvas pixel spans exactly one image pixel', () => {
    const view: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'manual' };
    const [scaleX, scaleY] = uvTransform(view, VIEWPORT, LANDSCAPE);
    expect((scaleX / VIEWPORT.width) * LANDSCAPE.width).toBeCloseTo(1, 12);
    expect((scaleY / VIEWPORT.height) * LANDSCAPE.height).toBeCloseTo(1, 12);
  });

  test('maps the canvas centre to the view centre', () => {
    const view: View = { zoom: 2, center: { x: 0.3, y: 0.7 }, mode: 'manual' };
    const [scaleX, scaleY, offsetX, offsetY] = uvTransform(view, VIEWPORT, LANDSCAPE);
    expect(0.5 * scaleX + offsetX).toBeCloseTo(0.3, 12);
    expect(0.5 * scaleY + offsetY).toBeCloseTo(0.7, 12);
  });

  test('falls back to identity for empty sizes', () => {
    const view: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'fit' };
    expect(uvTransform(view, { width: 0, height: 0 }, LANDSCAPE)).toEqual([1, 1, 0, 0]);
  });
});

describe('clampView', () => {
  test('keeps the centre inside the image', () => {
    const view = clampView(
      { zoom: 1, center: { x: -3, y: 9 }, mode: 'manual' },
      VIEWPORT,
      LANDSCAPE,
    );
    expect(view.center).toEqual({ x: 0, y: 1 });
  });
});

describe('pinchStep', () => {
  test('spreading two fingers to twice the distance doubles the zoom about their midpoint', () => {
    const step = pinchStep(
      [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      [
        { x: 50, y: 100 },
        { x: 250, y: 100 },
      ],
    );
    expect(step.factor).toBeCloseTo(2);
    expect(step.anchor).toEqual({ x: 150, y: 100 });
    expect(step.pan).toEqual({ x: 0, y: 0 });
  });

  test('moving both fingers together pans without zooming', () => {
    const step = pinchStep(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      [
        { x: 5, y: 20 },
        { x: 15, y: 20 },
      ],
    );
    expect(step.factor).toBeCloseTo(1);
    expect(step.pan).toEqual({ x: 5, y: 20 });
  });

  test('does not divide by zero when the fingers start on the same point', () => {
    const same = { x: 1, y: 1 };
    expect(pinchStep([same, same], [same, { x: 9, y: 9 }]).factor).toBe(1);
  });
});

describe('wheelZoomFactor', () => {
  test('scrolling down zooms out and up zooms in, symmetrically', () => {
    const out = wheelZoomFactor(100, 0, false, 800);
    const into = wheelZoomFactor(-100, 0, false, 800);
    expect(out).toBeLessThan(1);
    expect(into).toBeGreaterThan(1);
    expect(out * into).toBeCloseTo(1, 12);
  });

  test('normalises line and page deltas to pixels', () => {
    expect(wheelZoomFactor(1, 1, false, 800)).toBeCloseTo(wheelZoomFactor(16, 0, false, 800), 12);
    // Page height stays under the pixel-mode clamp so both sides are unclamped.
    expect(wheelZoomFactor(1, 2, false, 30)).toBeCloseTo(wheelZoomFactor(30, 0, false, 30), 12);
  });

  test('gives trackpad pinches more gain than mouse wheels', () => {
    expect(wheelZoomFactor(-10, 0, true, 800)).toBeGreaterThan(wheelZoomFactor(-10, 0, false, 800));
  });
});
