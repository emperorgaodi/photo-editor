import styles from '@/app/RemoveOverlay.module.css';
import { useToolStore } from '@/store/toolStore';
import { useViewStore } from '@/store/viewStore';

/** Shows the area painted with the Remove tool as a translucent red wash. */
export function RemoveOverlay() {
  const dabs = useToolStore((state) => state.removeDabs);
  const { view, viewport, image } = useViewStore();
  if (!image || viewport.width === 0 || dabs.length === 0) return null;

  // Image uv -> canvas device pixels (the SVG's viewBox is the canvas buffer).
  const shorter = Math.min(image.width, image.height);
  return (
    <svg
      className={styles.root}
      viewBox={`0 0 ${viewport.width} ${viewport.height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <g className={styles.paint}>
        {dabs.map((dab, index) => (
          <circle
            key={index}
            cx={viewport.width / 2 + (dab.x - view.center.x) * view.zoom * image.width}
            cy={viewport.height / 2 + (dab.y - view.center.y) * view.zoom * image.height}
            r={dab.radius * view.zoom * shorter}
          />
        ))}
      </g>
    </svg>
  );
}
