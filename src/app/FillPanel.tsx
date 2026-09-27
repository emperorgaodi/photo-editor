/**
 * Content-aware fill controls (M6). Toggles the click-to-remove tool, sizes the
 * fill disc, and clears applied fills. The actual fill runs in `AppShell`'s
 * `onFillAt` handler (reads source pixels → PatchMatch worker → a raster patch).
 * Draft copy pending owner taste.
 */
import styles from '@/app/AppShell.module.css';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';

export function FillPanel() {
  const isFilling = useToolStore((state) => state.isFilling);
  const fillRadius = useToolStore((state) => state.fillRadius);
  const startFill = useToolStore((state) => state.startFill);
  const stopFill = useToolStore((state) => state.stopFill);
  const setFillRadius = useToolStore((state) => state.setFillRadius);
  const patchCount = useEditStore((state) => state.patches.length);
  const clearPatches = useEditStore((state) => state.clearPatches);

  return (
    <section className={styles.panelSection} aria-label="Content-aware fill">
      <div className={styles.panelHeading}>Content-aware fill</div>
      <div className={styles.geoRow}>
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={isFilling}
          data-on={isFilling}
          onClick={() => (isFilling ? stopFill() : startFill())}
        >
          {isFilling ? 'Filling — click an object' : 'Content-aware fill'}
        </button>
        {patchCount > 0 && (
          <button type="button" className={styles.geoButton} onClick={clearPatches}>
            Clear fills ({patchCount})
          </button>
        )}
      </div>
      <label className={styles.geoRow}>
        Size
        <input
          type="range"
          min={0.01}
          max={0.3}
          step={0.005}
          value={fillRadius}
          onChange={(event) => setFillRadius(Number(event.target.value))}
          aria-label="Fill size"
        />
      </label>
      <p className={styles.panelNote}>Click an object or blemish to remove it.</p>
    </section>
  );
}
