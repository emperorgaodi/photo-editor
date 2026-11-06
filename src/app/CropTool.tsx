/**
 * The interactive crop overlay. Shown over the viewport while cropping.
 *
 * On open it fits the view and temporarily clears the crop so the whole image is
 * visible, with a rectangle (starting from the existing crop) the user drags by
 * its corners or body. Enter/Apply commit the rectangle as the new crop; Esc/
 * Cancel restore the previous one. The image is shown inset (CROP_INSET) so the
 * handles are easy to grab; dragging outside the rectangle straightens the photo.
 * Aspect presets, overlay and angle controls live in CropPanel (right panel).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from '@/app/CropTool.module.css';
import {
  applyAspectRatio,
  clampCrop,
  dragCorner,
  dragCornerLocked,
  moveCrop,
  type CropCorner,
} from '@/edits/cropMath';
import { FULL_CROP, type CropRect } from '@/edits/geometry';
import { EDIT_RANGES } from '@/edits/ranges';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';
import { useViewStore } from '@/store/viewStore';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The contained (letterboxed) rectangle of an image inside a container. */
function containRect(containerWidth: number, containerHeight: number, imageAspect: number): Box {
  const containerAspect = containerWidth / containerHeight;
  const width = imageAspect > containerAspect ? containerWidth : containerHeight * imageAspect;
  const height = imageAspect > containerAspect ? containerWidth / imageAspect : containerHeight;
  return { left: (containerWidth - width) / 2, top: (containerHeight - height) / 2, width, height };
}

const CORNERS: CropCorner[] = ['nw', 'ne', 'sw', 'se'];
type DragTarget = CropCorner | 'move' | 'rotate';

/** Image scale while cropping, leaving room around the edges to grab handles. */
const CROP_INSET = 0.85;
/** How far (as a w/h ratio multiple) a corner drag must stray before a locked aspect lets go. */
const ASPECT_RELEASE = 1.4;

/** Aspect presets. `ratio` is width/height in pixels; 0 = free, -1 = the source aspect. */
export const ASPECT_PRESETS: readonly { label: string; ratio: number }[] = [
  { label: 'Free', ratio: 0 },
  { label: 'Original', ratio: -1 },
  { label: '1:1', ratio: 1 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '16:9', ratio: 16 / 9 },
];

export function CropTool() {
  const image = useViewStore((state) => state.image);
  const setCrop = useEditStore((state) => state.setCrop);
  const commit = useEditStore((state) => state.commit);
  const stopCrop = useToolStore((state) => state.stopCrop);

  const rootRef = useRef<HTMLDivElement>(null);
  const [container, setContainer] = useState<Box>({ left: 0, top: 0, width: 0, height: 0 });
  const overlayMode = useToolStore((state) => state.cropOverlay);
  const activeRatio = useToolStore((state) => state.cropRatio);
  const setActiveRatio = useToolStore((state) => state.setCropRatio);
  const [crop, setLocalCrop] = useState<CropRect>(FULL_CROP);
  const cropRef = useRef<CropRect>(FULL_CROP);
  cropRef.current = crop;
  const priorCropRef = useRef<CropRect>(FULL_CROP);
  const drag = useRef<{
    target: DragTarget;
    x: number;
    y: number;
    free: CropRect;
    startAngle: number;
    startRotate: number;
  } | null>(null);
  const imageAspect = image ? image.width / image.height : 1;
  const pixelRatio = activeRatio === -1 ? imageAspect : activeRatio;

  // Picking a preset in CropPanel reshapes the rectangle to it.
  useEffect(() => {
    if (pixelRatio > 0)
      setLocalCrop((current) => applyAspectRatio(current, pixelRatio, imageAspect));
  }, [pixelRatio, imageAspect]);

  // On open: remember the current crop, fit the view and show the whole image.
  useEffect(() => {
    const prior = useEditStore.getState().geometry.crop;
    priorCropRef.current = prior;
    setLocalCrop(prior);
    // An existing non-original crop reopens as Free so its shape isn't forced back.
    useToolStore.getState().setCropRatio(Math.abs(prior.width / prior.height - 1) < 0.001 ? -1 : 0);
    useEditStore.getState().setCrop(FULL_CROP);
    // Clearing the crop re-fits the view, so inset on the next frame.
    const frame = requestAnimationFrame(() => {
      const view = useViewStore.getState();
      view.fit();
      view.zoomAt(CROP_INSET, { x: view.viewport.width / 2, y: view.viewport.height / 2 });
    });
    return () => {
      cancelAnimationFrame(frame);
      useViewStore.getState().fit();
    };
  }, []);

  // Measure the overlay so normalised crop coordinates map to pixels.
  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    const measure = () =>
      setContainer({ left: 0, top: 0, width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  function applyCrop(): void {
    setCrop(clampCrop(cropRef.current));
    commit('Crop');
    stopCrop();
  }
  function cancel(): void {
    setCrop(priorCropRef.current);
    stopCrop();
  }

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      // Read the latest crop via the ref, so the listener never goes stale.
      if (event.key === 'Enter') {
        setCrop(clampCrop(cropRef.current));
        commit('Crop');
        stopCrop();
      } else if (event.key === 'Escape') {
        setCrop(priorCropRef.current);
        stopCrop();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [setCrop, commit, stopCrop]);

  const fitted =
    image && container.width > 0
      ? containRect(container.width, container.height, image.width / image.height)
      : null;
  const imageBox = fitted && {
    left: fitted.left + (fitted.width * (1 - CROP_INSET)) / 2,
    top: fitted.top + (fitted.height * (1 - CROP_INSET)) / 2,
    width: fitted.width * CROP_INSET,
    height: fitted.height * CROP_INSET,
  };
  const angleAt = (event: React.PointerEvent) =>
    imageBox
      ? (Math.atan2(
          event.clientY - (imageBox.top + imageBox.height / 2),
          event.clientX - (imageBox.left + imageBox.width / 2),
        ) *
          180) /
        Math.PI
      : 0;

  function handlePointerDown(target: DragTarget, event: React.PointerEvent): void {
    event.stopPropagation();
    // Set the drag state first: pointer capture can throw and must not skip it.
    drag.current = {
      target,
      x: event.clientX,
      y: event.clientY,
      free: cropRef.current,
      startAngle: angleAt(event),
      startRotate: useEditStore.getState().params.perspRotate,
    };
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // No active pointer to capture (e.g. synthetic events); dragging still works.
    }
  }

  function handlePointerMove(event: React.PointerEvent): void {
    const state = drag.current;
    if (!state || !imageBox) return;
    if (state.target === 'rotate') {
      const range = EDIT_RANGES.perspRotate;
      const next = state.startRotate + (angleAt(event) - state.startAngle);
      useEditStore
        .getState()
        .setParam(
          'perspRotate',
          Math.round(Math.min(range.max, Math.max(range.min, next)) * 10) / 10,
        );
      return;
    }
    const dx = (event.clientX - state.x) / imageBox.width;
    const dy = (event.clientY - state.y) / imageBox.height;
    state.x = event.clientX;
    state.y = event.clientY;
    const target = state.target;
    if (target === 'move') {
      setLocalCrop((current) => moveCrop(current, dx, dy));
      return;
    }
    // A locked aspect resists: the corner follows the ratio until the free-form
    // shape strays more than ASPECT_RELEASE from it, then it drops to Free.
    state.free = dragCorner(state.free, target, dx, dy);
    if (pixelRatio > 0) {
      const targetWH = pixelRatio / imageAspect;
      const stray = Math.abs(Math.log(state.free.width / state.free.height / targetWH));
      if (stray < Math.log(ASPECT_RELEASE)) {
        setLocalCrop((current) => dragCornerLocked(current, target, dx, dy, targetWH));
        return;
      }
      setActiveRatio(0);
      setLocalCrop(state.free);
      return;
    }
    setLocalCrop((current) => dragCorner(current, target, dx, dy));
  }

  function handlePointerUp(event: React.PointerEvent): void {
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    if (drag.current?.target === 'rotate') commit('Straighten', 'perspRotate');
    drag.current = null;
  }

  const rectStyle = imageBox
    ? {
        left: imageBox.left + crop.x * imageBox.width,
        top: imageBox.top + crop.y * imageBox.height,
        width: crop.width * imageBox.width,
        height: crop.height * imageBox.height,
      }
    : undefined;

  return (
    <div
      className={styles.root}
      ref={rootRef}
      onPointerDown={(event) => {
        if (!(event.target as HTMLElement).closest('button')) handlePointerDown('rotate', event);
      }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      title="Drag outside the crop to straighten"
    >
      {rectStyle && (
        <div
          className={styles.rect}
          style={rectStyle}
          onPointerDown={(event) => handlePointerDown('move', event)}
          role="group"
          aria-label="Crop rectangle"
        >
          {overlayMode === 'thirds' && (
            <>
              <span className={styles.thirdV} style={{ left: '33.33%' }} />
              <span className={styles.thirdV} style={{ left: '66.66%' }} />
              <span className={styles.thirdH} style={{ top: '33.33%' }} />
              <span className={styles.thirdH} style={{ top: '66.66%' }} />
            </>
          )}
          {overlayMode === 'golden' && (
            <>
              <span className={styles.thirdV} style={{ left: '38.2%' }} />
              <span className={styles.thirdV} style={{ left: '61.8%' }} />
              <span className={styles.thirdH} style={{ top: '38.2%' }} />
              <span className={styles.thirdH} style={{ top: '61.8%' }} />
            </>
          )}
          {overlayMode === 'diagonal' && (
            <svg
              className={styles.diagOverlay}
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <line
                x1="0"
                y1="0"
                x2="100"
                y2="100"
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="0.5"
              />
              <line
                x1="0"
                y1="100"
                x2="100"
                y2="0"
                stroke="rgba(255,255,255,0.35)"
                strokeWidth="0.5"
              />
            </svg>
          )}
          {CORNERS.map((corner) => (
            <span
              key={corner}
              className={`${styles.handle} ${styles[corner]}`}
              onPointerDown={(event) => handlePointerDown(corner, event)}
              aria-label={`Crop ${corner} corner`}
              role="slider"
              tabIndex={-1}
            />
          ))}
        </div>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.cancel} onClick={cancel}>
          Cancel
        </button>
        <button type="button" className={styles.apply} onClick={applyCrop}>
          Apply crop
        </button>
      </div>
    </div>
  );
}
