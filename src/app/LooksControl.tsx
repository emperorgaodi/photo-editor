/**
 * Look selector (final tone map): a small segmented control choosing Original or
 * AgX. `look` is a numeric EditParams scalar, so selecting one records an undoable
 * step and persists like any other adjustment. Draft UI/copy pending owner taste.
 */
import styles from '@/app/AppShell.module.css';
import { LOOK_OPTIONS } from '@/edits/looks';
import { useEditStore } from '@/store/editStore';

export function LooksControl() {
  const look = useEditStore((state) => state.params.look);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);

  const select = (value: number, label: string) => {
    if (value === look) return;
    setParam('look', value);
    commit(`Look: ${label}`);
  };

  return (
    <section className={styles.panelSection} aria-labelledby="look-heading">
      <h2 id="look-heading" className={styles.panelHeading}>
        Look
      </h2>
      <div className={styles.geoRow} role="group" aria-labelledby="look-heading">
        {LOOK_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={styles.geoButton}
            aria-pressed={option.value === look}
            onClick={() => select(option.value, option.label)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </section>
  );
}
