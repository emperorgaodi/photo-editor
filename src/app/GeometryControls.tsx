/**
 * Crop & rotate section of the Basic panel: 90° rotation, flips and a reset.
 * The interactive crop overlay (drag handles, aspect presets, straighten) is a
 * separate piece; these discrete transforms need no canvas interaction.
 */
import styles from '@/app/AppShell.module.css';
import { isIdentityGeometry } from '@/edits/geometry';
import { useEditStore } from '@/store/editStore';

export function GeometryControls() {
  const geometry = useEditStore((state) => state.geometry);
  const rotateBy = useEditStore((state) => state.rotateBy);
  const toggleFlipH = useEditStore((state) => state.toggleFlipH);
  const toggleFlipV = useEditStore((state) => state.toggleFlipV);
  const resetGeometry = useEditStore((state) => state.resetGeometry);
  const canReset = !isIdentityGeometry(geometry);

  return (
    <section className={styles.panelSection} aria-labelledby="geometry-heading">
      <h2 id="geometry-heading" className={styles.panelHeading}>
        Crop &amp; rotate
      </h2>
      <div className={styles.geoRow}>
        <button
          type="button"
          className={styles.geoButton}
          onClick={() => rotateBy(-1)}
          aria-label="Rotate left"
          title="Rotate left"
        >
          ⟲
        </button>
        <button
          type="button"
          className={styles.geoButton}
          onClick={() => rotateBy(1)}
          aria-label="Rotate right"
          title="Rotate right"
        >
          ⟳
        </button>
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={geometry.flipH}
          onClick={toggleFlipH}
          aria-label="Flip horizontal"
          title="Flip horizontal"
        >
          ⇋
        </button>
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={geometry.flipV}
          onClick={toggleFlipV}
          aria-label="Flip vertical"
          title="Flip vertical"
        >
          ⇅
        </button>
        <button
          type="button"
          className={styles.geoButton}
          onClick={resetGeometry}
          disabled={!canReset}
        >
          Reset
        </button>
      </div>
      <p className={styles.panelNote}>Interactive crop handles arrive next.</p>
    </section>
  );
}
