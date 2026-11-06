/**
 * Pure maths for the on-screen view: fitting, zooming about a point, panning,
 * pinch and wheel gestures, and the UV transform the output shader applies.
 *
 * Units: viewport sizes and anchor points are **device pixels** with a top-left
 * origin; image sizes are **source-image pixels**; `center` is **normalised**
 * 0..1 image coordinates, so a view survives changes of preview resolution.
 */

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** `fit` re-fits whenever the viewport resizes; `manual` keeps zoom and position. */
export type ViewMode = 'fit' | 'manual';

export interface View {
  /** Device pixels per image pixel. 1 = 100%: one image pixel per screen pixel. */
  zoom: number;
  /** The image point shown at the centre of the viewport, normalised 0..1. */
  center: Point;
  mode: ViewMode;
}

/** 3200%, enough to inspect individual pixels on a small window. */
export const MAX_ZOOM = 32;
/** The user may zoom out to half of whichever is smaller: fit or 100%. */
export const MIN_ZOOM_RATIO = 0.5;

/** `WheelEvent.deltaMode` values. */
const DELTA_MODE_LINE = 1;
const DELTA_MODE_PAGE = 2;
/** Pixels per wheel "line", matching common browser behaviour. */
const WHEEL_LINE_PX = 16;
/** Zoom sensitivity for mouse wheels. */
const WHEEL_ZOOM_PER_PX = 0.0004;
/** Maximum pixel-mode delta accepted per wheel event — caps Windows/Tauri large deltas. */
const WHEEL_DELTA_CLAMP = 40;
/** Trackpad pinches arrive as ctrl+wheel with small deltas, so they need more gain. */
const TRACKPAD_PINCH_ZOOM_PER_PX = 0.01;
/** Zoom levels closer than this are treated as equal. */
const ZOOM_EPSILON = 1e-6;

const CENTERED: Point = { x: 0.5, y: 0.5 };

function hasArea(size: Size): boolean {
  return size.width > 0 && size.height > 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function viewportCenter(viewport: Size): Point {
  return { x: viewport.width / 2, y: viewport.height / 2 };
}

/** Zoom at which the whole image fits inside the viewport. 1 when either size is empty. */
export function fitZoom(viewport: Size, image: Size): number {
  if (!hasArea(viewport) || !hasArea(image)) return 1;
  return Math.min(viewport.width / image.width, viewport.height / image.height);
}

/** The whole image, centred. */
export function fittedView(viewport: Size, image: Size): View {
  return { zoom: fitZoom(viewport, image), center: CENTERED, mode: 'fit' };
}

/** Keeps zoom within limits and the centre inside the image. */
export function clampView(view: View, viewport: Size, image: Size): View {
  const minZoom = Math.min(1, fitZoom(viewport, image)) * MIN_ZOOM_RATIO;
  return {
    ...view,
    zoom: clamp(view.zoom, minZoom, MAX_ZOOM),
    center: { x: clamp(view.center.x, 0, 1), y: clamp(view.center.y, 0, 1) },
  };
}

/** The normalised image point under a viewport point. */
export function imagePointAt(view: View, point: Point, viewport: Size, image: Size): Point {
  const middle = viewportCenter(viewport);
  return {
    x: view.center.x + (point.x - middle.x) / (view.zoom * image.width),
    y: view.center.y + (point.y - middle.y) / (view.zoom * image.height),
  };
}

/**
 * Sets an absolute zoom while keeping the image point under `anchor` fixed on
 * screen — the behaviour users expect from wheel and pinch zoom.
 */
export function zoomTo(view: View, zoom: number, anchor: Point, viewport: Size, image: Size): View {
  if (!hasArea(image) || !(zoom > 0)) return view;
  const target = clampView({ ...view, zoom }, viewport, image).zoom;
  const fixed = imagePointAt(view, anchor, viewport, image);
  const middle = viewportCenter(viewport);
  const center = {
    x: fixed.x - (anchor.x - middle.x) / (target * image.width),
    y: fixed.y - (anchor.y - middle.y) / (target * image.height),
  };
  return clampView({ zoom: target, center, mode: 'manual' }, viewport, image);
}

/** Multiplies the zoom by `factor` about `anchor`. */
export function zoomAt(
  view: View,
  factor: number,
  anchor: Point,
  viewport: Size,
  image: Size,
): View {
  return factor > 0 ? zoomTo(view, view.zoom * factor, anchor, viewport, image) : view;
}

/** Moves the image by `delta` device pixels, as if dragged. */
export function panBy(view: View, delta: Point, viewport: Size, image: Size): View {
  if (!hasArea(image)) return view;
  const center = {
    x: view.center.x - delta.x / (view.zoom * image.width),
    y: view.center.y - delta.y / (view.zoom * image.height),
  };
  return clampView({ ...view, center, mode: 'manual' }, viewport, image);
}

/**
 * At whole-number zoom levels, nudges the centre so image pixel edges land on
 * device pixel edges. Without this, odd image or viewport sizes put every
 * sample half a pixel off and 100% looks slightly soft.
 */
export function snapToPixelGrid(view: View, viewport: Size, image: Size): View {
  const isWholeZoom = Math.abs(view.zoom - Math.round(view.zoom)) < ZOOM_EPSILON;
  if (!hasArea(image) || !isWholeZoom || view.zoom < 1) return view;
  const snapAxis = (center: number, viewportLength: number, imageLength: number): number => {
    const scaledLength = imageLength * view.zoom;
    const leadingEdge = viewportLength / 2 - center * scaledLength;
    return (viewportLength / 2 - Math.round(leadingEdge)) / scaledLength;
  };
  return {
    ...view,
    center: {
      x: snapAxis(view.center.x, viewport.width, image.width),
      y: snapAxis(view.center.y, viewport.height, image.height),
    },
  };
}

/**
 * The Z key: from Fit go to 100% about `anchor`; from anything else, back to Fit.
 * @param anchor Defaults to the viewport centre.
 */
export function toggleFitOneToOne(
  view: View,
  viewport: Size,
  image: Size,
  anchor: Point = viewportCenter(viewport),
): View {
  if (view.mode !== 'fit') return fittedView(viewport, image);
  return snapToPixelGrid(zoomTo(view, 1, anchor, viewport, image), viewport, image);
}

/**
 * The `u_uvTransform` uniform for drawing `image` into `viewport` under `view`:
 * `[scaleX, scaleY, offsetX, offsetY]`, mapping canvas UV to image UV.
 * Identity when any size is empty.
 */
export function uvTransform(
  view: View,
  viewport: Size,
  image: Size,
): [number, number, number, number] {
  if (!hasArea(viewport) || !hasArea(image) || !(view.zoom > 0)) return [1, 1, 0, 0];
  const scaleX = viewport.width / (view.zoom * image.width);
  const scaleY = viewport.height / (view.zoom * image.height);
  return [scaleX, scaleY, view.center.x - scaleX / 2, view.center.y - scaleY / 2];
}

/** One incremental step of a two-finger gesture. */
export interface PinchStep {
  /** Zoom multiplier: ratio of finger distances. */
  factor: number;
  /** Where to zoom about: the fingers' current midpoint. */
  anchor: Point;
  /** How far the midpoint moved, applied as a pan. */
  pan: Point;
}

/** Derives zoom and pan from two pointers' previous and current positions. */
export function pinchStep(
  previous: readonly [Point, Point],
  next: readonly [Point, Point],
): PinchStep {
  const distance = ([a, b]: readonly [Point, Point]) => Math.hypot(b.x - a.x, b.y - a.y);
  const midpoint = ([a, b]: readonly [Point, Point]): Point => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  });
  const before = distance(previous);
  const from = midpoint(previous);
  const to = midpoint(next);
  return {
    factor: before > 0 ? distance(next) / before : 1,
    anchor: to,
    pan: { x: to.x - from.x, y: to.y - from.y },
  };
}

/**
 * Zoom multiplier for a wheel event. Scrolling down (positive delta) zooms out.
 *
 * @param deltaY `WheelEvent.deltaY`.
 * @param deltaMode `WheelEvent.deltaMode` (pixels, lines or pages).
 * @param isTrackpadPinch `WheelEvent.ctrlKey` — browsers report trackpad pinches this way.
 * @param pageHeightPx Height used when the delta is measured in pages.
 */
export function wheelZoomFactor(
  deltaY: number,
  deltaMode: number,
  isTrackpadPinch: boolean,
  pageHeightPx: number,
): number {
  const unit =
    deltaMode === DELTA_MODE_LINE
      ? WHEEL_LINE_PX
      : deltaMode === DELTA_MODE_PAGE
        ? pageHeightPx
        : 1;
  const sensitivity = isTrackpadPinch ? TRACKPAD_PINCH_ZOOM_PER_PX : WHEEL_ZOOM_PER_PX;
  // ponytail: clamp pixel-mode delta to prevent Windows/Tauri oversized wheel events (~300-500/notch)
  const effectiveDelta =
    deltaMode === 0 ? clamp(deltaY, -WHEEL_DELTA_CLAMP, WHEEL_DELTA_CLAMP) : deltaY;
  return Math.exp(-effectiveDelta * unit * sensitivity);
}
