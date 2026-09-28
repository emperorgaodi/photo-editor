/**
 * The history panel: every undoable step with a human label, newest first.
 * Clicking a step jumps to it (the same as repeated undo/redo).
 */
import styles from '@/app/HistoryPanel.module.css';
import appStyles from '@/app/AppShell.module.css';
import { useEditStore } from '@/store/editStore';

export function HistoryPanel() {
  const entries = useEditStore((state) => state.history.entries);
  const index = useEditStore((state) => state.history.index);
  const jumpTo = useEditStore((state) => state.jumpTo);

  return (
    <section className={appStyles.panelSection} aria-labelledby="history-heading">
      <h2 id="history-heading" className={appStyles.panelHeading}>
        History
      </h2>
      <ol className={styles.list}>
        {entries
          .map((entry, position) => ({ entry, position }))
          .reverse()
          .map(({ entry, position }) => (
            <li key={position}>
              <button
                type="button"
                className={styles.step}
                aria-current={position === index}
                onClick={() => jumpTo(position)}
              >
                {entry.label}
              </button>
            </li>
          ))}
      </ol>
    </section>
  );
}
