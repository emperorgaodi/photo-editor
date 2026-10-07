/**
 * The interactive crop overlay. Shown over the viewport while cropping.
 *
 * On open it fits the view and temporarily clears the crop so the whole image is
 * visible, with a rectangle (starting from the existing crop) the user drags by
 * its corners or body. Enter/Apply commit the rectangle as the new crop; Esc/
 * Cancel restore the previous one. Free-form only for now: aspect presets and
 * straighten are not wired here yet, and it assumes an unrotated, unflipped image
 * (AppShell only offers Crop then).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from '@/app/CropTool.module.css';
import {
  applyAspectRatio,
  clampCrop,
  dragCorner,
  moveCrop,
  type CropCorner,
} from '@/edits/cropMath';
import { FULL_CROP, type CropRect } from '@/edits/geometry';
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
type DragTarget = CropCorner | 'move';

/** Aspect presets. `ratio` is width/height in pixels; 0 = free, -1 = the source aspect. */
const ASPECT_PRESETS: readonly { label: string; ratio: number }[] = [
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
  const [overlayMode, setOverlayMode] = useState<'thirds' | 'golden' | 'diagonal' | 'none'>('thirds');
  const cycleOverlay = () => setOverlayMode((m) =>
    m === 'thirds' ? 'golden' : m === 'golden' ? 'diagonal' : m === 'diagonal' ? 'none' : 'thirds'
  );
  const [crop, setLocalCrop] = useState<CropRect>(FULL_CROP);
  const cropRef = useRef<CropRect>(FULL_CROP);
  cropRef.current = crop;
  const priorCropRef = useRef<CropRect>(FULL_CROP);
  const drag = useRef<{ target: DragTarget; x: number; y: number } | null>(null);
  // The selected preset's `ratio` sentinel (0 = free), for highlighting only.
  const [activeRatio, setActiveRatio] = useState(0);
  const imageAspect = image ? image.width / image.height : 1;

  function selectAspect(ratio: number): void {
    setActiveRatio(ratio);
    const pixelRatio = ratio === -1 ? imageAspect : ratio;
    if (pixelRatio > 0)
      setLocalCrop((current) => applyAspectRatio(current, pixelRatio, imageAspect));
  }

  // On open: remember the current crop, fit the view and show the whole image.
  useEffect(() => {
    priorCropRef.current = useEditStore.getState().geometry.crop;
    setLocalCrop(priorCropRef.current);
    useViewStore.getState().fit();
    useEditStore.getState().setCrop(FULL_CROP);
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

  const imageBox =
    image && container.width > 0
      ? containRect(container.width, container.height, image.width / image.height)
      : null;

  function handlePointerDown(target: DragTarget, event: React.PointerEvent): void {
    event.stopPropagation();
    // Set the drag state first: pointer capture can throw and must not skip it.
    drag.current = { target, x: event.clientX, y: event.clientY };
    try {
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      // No active pointer to capture (e.g. synthetic events); dragging still works.
    }
  }

  function handlePointerMove(event: React.PointerEvent): void {
    const state = drag.current;
    if (!state || !imageBox) return;
    const dx = (event.clientX - state.x) / imageBox.width;
    const dy = (event.clientY - state.y) / imageBox.height;
    state.x = event.clientX;
    state.y = event.clientY;
    // A corner drag is free-form, so it clears any locked aspect (a move keeps it).
    if (state.target !== 'move' && activeRatio !== 0) setActiveRatio(0);
    setLocalCrop((current) =>
      state.target === 'move'
        ? moveCrop(current, dx, dy)
        : dragCorner(current, state.target, dx, dy),
    );
  }

  function handlePointerUp(event: React.PointerEvent): void {
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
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
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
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
            <svg className={styles.diagOverlay} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <line x1="0" y1="0" x2="100" y2="100" stroke="rgba(255,255,255,0.35)" strokeWidth="0.5" />
              <line x1="0" y1="100" x2="100" y2="0" stroke="rgba(255,255,255,0.35)" strokeWidth="0.5" />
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
      <div className={styles.presets} role="group" aria-label="Crop aspect ratio">
        {ASPECT_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className={styles.preset}
            aria-pressed={preset.ratio === activeRatio}
            onClick={() => selectAspect(preset.ratio)}
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          className={styles.preset}
          onClick={cycleOverlay}
          title="Cycle overlay (thirds → golden ratio → diagonal → none)"
        >
          {overlayMode === 'thirds' ? '⅓' : overlayMode === 'golden' ? 'φ' : overlayMode === 'diagonal' ? '╲' : '○'}
        </button>
      </div>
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
