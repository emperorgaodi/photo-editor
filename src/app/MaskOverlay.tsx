/**
 * On-canvas handles for the selected mask (M5). Linear masks show their two
 * endpoints; radial masks show a centre plus edge handles for each radius. Points
 * are in normalised displayed-image coordinates and are mapped to CSS pixels
 * through the live view transform, so handles stay correct under zoom and pan.
 * Rotation is not draggable yet (a follow-up). Draft UI pending owner taste.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import styles from '@/app/MaskOverlay.module.css';
import { maskOf, type Mask, type Point } from '@/edits/mask';
import { useEditStore } from '@/store/editStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useViewStore } from '@/store/viewStore';

interface Size {
  width: number;
  height: number;
}

/** Which handle is being dragged. */
type Handle = 'p0' | 'p1' | 'center' | 'radiusX' | 'radiusY';

export function MaskOverlay() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Size>({ width: 0, height: 0 });
  const drag = useRef<Handle | null>(null);

  const image = useViewStore((state) => state.image);
  const view = useViewStore((state) => state.view);
  const viewport = useViewStore((state) => state.viewport);
  const selectedId = useMaskUiStore((state) => state.selectedId);
  const componentId = useMaskUiStore((state) => state.componentId);
  const local = useEditStore((state) => state.locals.find((l) => l.id === selectedId) ?? null);
  const setLocalMask = useEditStore((state) => state.setLocalMask);
  const commit = useEditStore((state) => state.commit);

  useLayoutEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (!local || !image || box.width === 0 || viewport.width === 0) {
    return <div ref={rootRef} className={styles.root} />;
  }

  // CSS pixels per device pixel (≈ 1/DPR), separately per axis to be safe.
  const kx = box.width / viewport.width;
  const ky = box.height / viewport.height;

  /** Normalised displayed-image point → CSS pixels within the overlay. */
  const toScreen = (p: Point) => ({
    x: box.width / 2 + image.width * (p.x - view.center.x) * view.zoom * kx,
    y: box.height / 2 + image.height * (p.y - view.center.y) * view.zoom * ky,
  });
  /** CSS pixels → normalised displayed-image point. */
  const toImage = (cx: number, cy: number): Point => ({
    x: view.center.x + (cx - box.width / 2) / (image.width * view.zoom * kx),
    y: view.center.y + (cy - box.height / 2) / (image.height * view.zoom * ky),
  });

  function handleDown(handle: Handle, event: ReactPointerEvent): void {
    event.stopPropagation();
    drag.current = handle;
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  }

  function handleMove(event: ReactPointerEvent): void {
    if (!drag.current || !local) return;
    const rect = rootRef.current!.getBoundingClientRect();
    const p = toImage(event.clientX - rect.left, event.clientY - rect.top);
    const mask = maskOf(local, componentId);
    const set = (next: Mask) => setLocalMask(local.id, next, componentId);
    if (mask.kind === 'linear') {
      if (drag.current === 'p0') set({ ...mask, p0: p });
      else if (drag.current === 'p1') set({ ...mask, p1: p });
    } else if (mask.kind === 'radial') {
      if (drag.current === 'center') set({ ...mask, center: p });
      else if (drag.current === 'radiusX')
        set({ ...mask, radiusX: Math.max(0.02, Math.abs(p.x - mask.center.x)) });
      else if (drag.current === 'radiusY')
        set({ ...mask, radiusY: Math.max(0.02, Math.abs(p.y - mask.center.y)) });
    }
  }

  function handleUp(event: ReactPointerEvent): void {
    if (!drag.current) return;
    (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    drag.current = null;
    commit('Mask position');
  }

  const mask = maskOf(local, componentId);

  return (
    <div
      ref={rootRef}
      className={styles.root}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
    >
      <svg className={styles.svg} width={box.width} height={box.height}>
        {mask.kind === 'linear' &&
          (() => {
            const a = toScreen(mask.p0);
            const b = toScreen(mask.p1);
            return (
              <>
                <line className={styles.line} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
                <circle
                  className={styles.handle}
                  cx={a.x}
                  cy={a.y}
                  r={8}
                  onPointerDown={(e) => handleDown('p0', e)}
                />
                <circle
                  className={styles.handle}
                  cx={b.x}
                  cy={b.y}
                  r={8}
                  onPointerDown={(e) => handleDown('p1', e)}
                />
              </>
            );
          })()}
        {mask.kind === 'radial' &&
          (() => {
            const c = toScreen(mask.center);
            const rx = mask.radiusX * image.width * view.zoom * kx;
            const ry = mask.radiusY * image.height * view.zoom * ky;
            const deg = (mask.rotation * 180) / Math.PI;
            return (
              <>
                <ellipse
                  className={styles.line}
                  cx={c.x}
                  cy={c.y}
                  rx={rx}
                  ry={ry}
                  transform={`rotate(${deg} ${c.x} ${c.y})`}
                />
                <circle
                  className={styles.handle}
                  cx={c.x}
                  cy={c.y}
                  r={8}
                  onPointerDown={(e) => handleDown('center', e)}
                />
                <circle
                  className={styles.handle}
                  cx={c.x + rx}
                  cy={c.y}
                  r={8}
                  onPointerDown={(e) => handleDown('radiusX', e)}
                />
                <circle
                  className={styles.handle}
                  cx={c.x}
                  cy={c.y + ry}
                  r={8}
                  onPointerDown={(e) => handleDown('radiusY', e)}
                />
              </>
            );
          })()}
      </svg>
    </div>
  );
}
