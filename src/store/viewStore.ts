/**
 * On-screen view state: canvas size, photo size, zoom and position.
 *
 * Session-only (a view is not worth restoring). All maths lives in
 * `engine/view.ts`; this store only applies it. The renderer subscribes to it
 * outside React, so zoom and pan changes never re-render components.
 */
import { create } from 'zustand';
import * as viewMath from '@/engine/view';
import type { PinchStep, Point, Size, View } from '@/engine/view';

const EMPTY_SIZE: Size = { width: 0, height: 0 };

/** The view before any photo is loaded. */
export const INITIAL_VIEW: View = { zoom: 1, center: { x: 0.5, y: 0.5 }, mode: 'fit' };

interface ViewState {
  /** Canvas drawing size in device pixels. */
  viewport: Size;
  /** Loaded photo size in source pixels, or `null` when nothing is open. */
  image: Size | null;
  view: View;
  /** Whether the canvas paints clipped highlights/shadows (toggled with `J`). */
  isClippingShown: boolean;
  /** Toggles the clipping overlay. The renderer reads this on the next draw. */
  toggleClipping: () => void;
  /** Whether to show the unedited original (toggled with `\`). Crop is kept. */
  isShowingBefore: boolean;
  /** Toggles the before/after comparison. */
  toggleBefore: () => void;
  /** Directly set whether the original is shown (for hold-key behaviour). */
  setShowingBefore: (value: boolean) => void;
  /** Whether the draggable before/after split is active (toggled with `Y`). */
  isSplitting: boolean;
  /** Divider position, 0..1 across the canvas. */
  splitX: number;
  toggleSplit: () => void;
  setSplitX: (x: number) => void;
  /** Updates the canvas size; re-fits in fit mode, otherwise keeps the view in bounds. */
  setViewportSize: (viewport: Size) => void;
  /** Sets the photo size and fits it, or resets when `null`. */
  setImageSize: (image: Size | null) => void;
  zoomAt: (factor: number, anchor: Point) => void;
  panBy: (delta: Point) => void;
  pinch: (step: PinchStep) => void;
  /** Fit ↔ 100%, zooming about `anchor` (defaults to the viewport centre). */
  toggleFitOneToOne: (anchor?: Point) => void;
  fit: () => void;
  /** True while a slider is being dragged; triggers proxy-resolution rendering. */
  isDraggingSlider: boolean;
  setDraggingSlider: (dragging: boolean) => void;
}

export const useViewStore = create<ViewState>()((set) => {
  /** Applies a view change only when a photo is loaded; otherwise leaves state untouched. */
  const updateView = (change: (state: ViewState, image: Size) => View) =>
    set((state) => (state.image ? { view: change(state, state.image) } : state));

  return {
    viewport: EMPTY_SIZE,
    image: null,
    view: INITIAL_VIEW,
    isClippingShown: false,
    isShowingBefore: false,
    isSplitting: false,
    splitX: 0.5,
    isDraggingSlider: false,

    setDraggingSlider: (dragging) => set({ isDraggingSlider: dragging }),
    toggleClipping: () => set((state) => ({ isClippingShown: !state.isClippingShown })),
    toggleBefore: () => set((state) => ({ isShowingBefore: !state.isShowingBefore })),
    setShowingBefore: (value) => set({ isShowingBefore: value }),
    toggleSplit: () => set((state) => ({ isSplitting: !state.isSplitting })),
    setSplitX: (x) => set({ splitX: Math.min(1, Math.max(0, x)) }),

    setViewportSize: (viewport) =>
      set((state) => {
        if (!state.image) return { viewport };
        const view =
          state.view.mode === 'fit'
            ? viewMath.fittedView(viewport, state.image)
            : viewMath.clampView(state.view, viewport, state.image);
        return { viewport, view };
      }),

    setImageSize: (image) =>
      set((state) => ({
        image,
        view: image ? viewMath.fittedView(state.viewport, image) : INITIAL_VIEW,
      })),

    zoomAt: (factor, anchor) =>
      updateView((state, image) =>
        viewMath.zoomAt(state.view, factor, anchor, state.viewport, image),
      ),

    panBy: (delta) =>
      updateView((state, image) => viewMath.panBy(state.view, delta, state.viewport, image)),

    pinch: ({ factor, anchor, pan }) =>
      updateView((state, image) => {
        const panned = viewMath.panBy(state.view, pan, state.viewport, image);
        return viewMath.zoomAt(panned, factor, anchor, state.viewport, image);
      }),

    toggleFitOneToOne: (anchor) =>
      updateView((state, image) =>
        viewMath.toggleFitOneToOne(state.view, state.viewport, image, anchor),
      ),

    fit: () => updateView((state, image) => viewMath.fittedView(state.viewport, image)),
  };
});
