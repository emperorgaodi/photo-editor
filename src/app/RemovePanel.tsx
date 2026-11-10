/**
 * Remove controls: paint over an object, then press Remove. The work runs in
 * `AppShell`'s `onRemove` handler (AI inpaint, PatchMatch fallback, then a raster
 * patch). Sits beside the content-aware fill controls, which are unchanged.
 * All copy is draft pending owner taste.
 */
import styles from '@/app/AppShell.module.css';
import { useToolStore } from '@/store/toolStore';

interface RemovePanelProps {
  onRemove: () => void;
}

export function RemovePanel({ onRemove }: RemovePanelProps) {
  const isRemoving = useToolStore((state) => state.isRemoving);
  const removeRadius = useToolStore((state) => state.removeRadius);
  const hasStrokes = useToolStore((state) => state.removeDabs.length > 0);
  const startRemove = useToolStore((state) => state.startRemove);
  const stopRemove = useToolStore((state) => state.stopRemove);
  const setRemoveRadius = useToolStore((state) => state.setRemoveRadius);
  const undoRemoveStroke = useToolStore((state) => state.undoRemoveStroke);
  const clearRemoveDabs = useToolStore((state) => state.clearRemoveDabs);

  return (
    <section className={styles.panelSection} aria-label="Remove">
      <div className={styles.panelHeading}>Remove</div>
      <div className={styles.geoRow}>
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={isRemoving}
          data-on={isRemoving}
          onClick={() => (isRemoving ? stopRemove() : startRemove())}
        >
          {isRemoving ? 'Painting — drag over the object' : 'Remove object'}
        </button>
      </div>
      {isRemoving && (
        <>
          <label className={styles.geoRow}>
            Size
            <input
              type="range"
              min={0.01}
              max={0.3}
              step={0.005}
              value={removeRadius}
              onChange={(event) => setRemoveRadius(Number(event.target.value))}
              aria-label="Remove brush size"
            />
          </label>
          <div className={styles.geoRow}>
            <button
              type="button"
              className={styles.geoButton}
              disabled={!hasStrokes}
              onClick={onRemove}
            >
              Remove
            </button>
            <button
              type="button"
              className={styles.geoButton}
              disabled={!hasStrokes}
              onClick={undoRemoveStroke}
            >
              Undo stroke
            </button>
            <button
              type="button"
              className={styles.geoButton}
              disabled={!hasStrokes}
              onClick={clearRemoveDabs}
            >
              Clear
            </button>
          </div>
          <p className={styles.panelNote}>Paint over what you want gone, then press Remove.</p>
        </>
      )}
    </section>
  );
}
