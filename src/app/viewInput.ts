/**
 * Turns raw pointer, wheel and keyboard events on the canvas into view actions.
 *
 * Plain DOM listeners rather than React props: these fire at input rate and must
 * not cause re-renders, and wheel handling needs `passive: false` to stop the page
 * scrolling or the browser zooming, which React's synthetic wheel event can't do.
 */
import { pinchStep, wheelZoomFactor, type PinchStep, type Point } from '@/engine/view';

export interface ViewInputActions {
  zoomAt: (factor: number, anchor: Point) => void;
  panBy: (delta: Point) => void;
  pinch: (step: PinchStep) => void;
  toggleFitOneToOne: (anchor?: Point) => void;
  fit: () => void;
  /** Called when a drag starts (`true`) and when the last pointer lifts (`false`). */
  onDragChange: (isDragging: boolean) => void;
  /** True while a brush, spot or picker owns the primary button, so it must not pan. */
  isToolActive?: () => boolean;
}

/** Fit ↔ 100%, matching Lightroom. */
const TOGGLE_ZOOM_KEY = 'z';
const PRIMARY_MOUSE_BUTTON = 0;
const MIDDLE_MOUSE_BUTTON = 1;
const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Whether the event target is a text field, so single-key shortcuts should be ignored. */
export function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement && (target.isContentEditable || EDITABLE_TAGS.has(target.tagName))
  );
}

/** A pointer position in canvas device pixels, top-left origin. */
function toDevicePoint(canvas: HTMLCanvasElement, event: MouseEvent): Point {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY };
}

/**
 * Attaches view input handling to `canvas`.
 * @returns A function that removes every listener.
 */
export function attachViewInput(canvas: HTMLCanvasElement, actions: ViewInputActions): () => void {
  const pointers = new Map<number, Point>();
  let hoverPoint: Point | null = null;
  let isToolDrag = false;

  const handlePointerDown = (event: PointerEvent) => {
    // Middle-drag pans too, so you can move around while a brush/spot tool owns the left button.
    if (event.pointerType === 'mouse' && event.button === MIDDLE_MOUSE_BUTTON)
      event.preventDefault();
    else if (event.pointerType === 'mouse' && event.button !== PRIMARY_MOUSE_BUTTON) return;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Capture only keeps a drag alive when the pointer leaves the canvas;
      // without it (e.g. synthetic events) dragging still works inside it.
    }
    pointers.set(event.pointerId, toDevicePoint(canvas, event));
    if (pointers.size === 1) {
      isToolDrag = event.button === PRIMARY_MOUSE_BUTTON && (actions.isToolActive?.() ?? false);
      actions.onDragChange(true);
    }
  };

  const handlePointerMove = (event: PointerEvent) => {
    const point = toDevicePoint(canvas, event);
    hoverPoint = point;
    const previous = pointers.get(event.pointerId);
    if (!previous) return;

    if (pointers.size === 1) {
      if (!isToolDrag) actions.panBy({ x: point.x - previous.x, y: point.y - previous.y });
    } else if (pointers.size === 2) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) actions.pinch(pinchStep([previous, other], [point, other]));
    }
    pointers.set(event.pointerId, point);
  };

  const handlePointerEnd = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    if (pointers.size === 0) actions.onDragChange(false);
  };

  const handlePointerLeave = () => {
    hoverPoint = null;
  };

  const handleWheel = (event: WheelEvent) => {
    event.preventDefault();
    // Plain wheel is reserved for tools (e.g. brush size); trackpad pinch arrives as ctrl+wheel.
    if (!event.ctrlKey) return;
    const factor = wheelZoomFactor(event.deltaY, event.deltaMode, event.ctrlKey, canvas.height);
    actions.zoomAt(factor, toDevicePoint(canvas, event));
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const isZoomKey = (event.ctrlKey || event.metaKey) && !event.altKey;
    if (isZoomKey && ['=', '+', '-', '_'].includes(event.key)) {
      event.preventDefault();
      const zoomIn = event.key === '=' || event.key === '+';
      const anchor = hoverPoint ?? { x: canvas.width / 2, y: canvas.height / 2 };
      actions.zoomAt(zoomIn ? 1.25 : 0.8, anchor);
      return;
    }
    if (isZoomKey && event.key === '0') {
      event.preventDefault(); // Fit to screen (also stops the browser resetting page zoom).
      actions.fit();
      return;
    }
    const hasModifier = event.ctrlKey || event.metaKey || event.altKey;
    if (event.key.toLowerCase() !== TOGGLE_ZOOM_KEY || hasModifier || event.repeat) return;
    if (isEditableTarget(event.target)) return;
    event.preventDefault();
    actions.toggleFitOneToOne(hoverPoint ?? undefined);
  };

  const handleDblClick = () => {
    if (!actions.isToolActive?.()) actions.fit(); // Two quick dabs are not a double-click.
  };

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  canvas.addEventListener('wheel', handleWheel, { passive: false });
  canvas.addEventListener('dblclick', handleDblClick);
  window.addEventListener('keydown', handleKeyDown);

  return () => {
    canvas.removeEventListener('pointerdown', handlePointerDown);
    canvas.removeEventListener('pointermove', handlePointerMove);
    canvas.removeEventListener('pointerup', handlePointerEnd);
    canvas.removeEventListener('pointercancel', handlePointerEnd);
    canvas.removeEventListener('pointerleave', handlePointerLeave);
    canvas.removeEventListener('wheel', handleWheel);
    canvas.removeEventListener('dblclick', handleDblClick);
    window.removeEventListener('keydown', handleKeyDown);
  };
}
