import { useEffect, useRef, useState } from 'react';

import styles from '@/app/SpotOverlay.module.css';
import { useToolStore } from '@/store/toolStore';
import { useEditStore } from '@/store/editStore';
import { useViewStore } from '@/store/viewStore';

/** Draws each retouch spot's target disc and source disc, joined by a line. */
export function SpotOverlay() {
  const retouch = useEditStore((state) => state.retouch);
  const { view, viewport, image } = useViewStore();
  const brushRadius = useToolStore((state) => state.retouchRadius);
  const svgRef = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const box = svgRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return;
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      setCursor(
        inside
          ? {
              x: ((event.clientX - box.left) / box.width) * viewport.width,
              y: ((event.clientY - box.top) / box.height) * viewport.height,
            }
          : null,
      );
    };
    window.addEventListener('pointermove', onMove);
    return () => window.removeEventListener('pointermove', onMove);
  }, [viewport.width, viewport.height]);

  if (!image || viewport.width === 0) return null;

  // Image uv → canvas device pixels (the SVG's viewBox is the canvas buffer).
  const toScreen = (u: number, v: number) => ({
    x: viewport.width / 2 + (u - view.center.x) * view.zoom * image.width,
    y: viewport.height / 2 + (v - view.center.y) * view.zoom * image.height,
  });

  return (
    <svg
      ref={svgRef}
      className={styles.root}
      viewBox={`0 0 ${viewport.width} ${viewport.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {retouch.map((spot) => {
        const dst = toScreen(spot.dst.x, spot.dst.y);
        const src = toScreen(spot.src.x, spot.src.y);
        const r = spot.dst.r * view.zoom * image.height;
        const gap = Math.hypot(src.x - dst.x, src.y - dst.y);
        // Run the link between the two rims, not through the discs.
        const t = gap > 2 * r ? r / gap : 0;
        return (
          <g key={spot.id}>
            {t > 0 && (
              <line
                className={styles.link}
                x1={dst.x + (src.x - dst.x) * t}
                y1={dst.y + (src.y - dst.y) * t}
                x2={src.x - (src.x - dst.x) * t}
                y2={src.y - (src.y - dst.y) * t}
              />
            )}
            <circle className={styles.source} cx={src.x} cy={src.y} r={r} />
            <circle className={styles.target} cx={dst.x} cy={dst.y} r={r} />
          </g>
        );
      })}
      {cursor && (
        <circle
          className={styles.brush}
          cx={cursor.x}
          cy={cursor.y}
          r={brushRadius * view.zoom * image.height}
        />
      )}
    </svg>
  );
}
