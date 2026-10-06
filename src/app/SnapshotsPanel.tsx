/**
 * Snapshots panel for the Develop module (#87).
 * Reuses versionStore — same data as the topbar Versions popover,
 * surfaced as a persistent panel list instead of a dropdown.
 */
import styles from '@/app/AppShell.module.css';
import { useVersionStore } from '@/store/versionStore';
import { useViewStore } from '@/store/viewStore';

function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'short' });
}

export function SnapshotsPanel() {
  const versions = useVersionStore((state) => state.versions);
  const create = useVersionStore((state) => state.create);
  const rename = useVersionStore((state) => state.rename);
  const remove = useVersionStore((state) => state.remove);
  const restore = useVersionStore((state) => state.restore);
  const hasImage = useViewStore((state) => state.image !== null);

  function handleAdd(): void {
    const name = window.prompt('Name this snapshot');
    const trimmed = name?.trim();
    if (trimmed) create(trimmed);
  }

  function handleRename(id: string, current: string): void {
    const name = window.prompt('Rename snapshot', current);
    const trimmed = name?.trim();
    if (trimmed) rename(id, trimmed);
  }

  return (
    <div className={styles.snapshotsPanel}>
      <button
        type="button"
        className={styles.textButton}
        onClick={handleAdd}
        disabled={!hasImage}
      >
        + Add snapshot
      </button>
      {versions.length === 0 ? (
        <p className={styles.snapshotsEmpty}>No snapshots yet.</p>
      ) : (
        <ul className={styles.snapshotsList}>
          {versions.map((v) => (
            <li key={v.id} className={styles.snapshotItem}>
              <button
                type="button"
                className={styles.snapshotName}
                onClick={() => restore(v.id)}
                title={`Restore "${v.name}" — ${formatDate(v.createdAt)}`}
              >
                {v.name}
              </button>
              <span className={styles.snapshotDate}>{formatDate(v.createdAt)}</span>
              <button
                type="button"
                className={styles.snapshotAction}
                onClick={() => handleRename(v.id, v.name)}
                title="Rename"
              >
                ✎
              </button>
              <button
                type="button"
                className={styles.snapshotAction}
                onClick={() => { if (window.confirm(`Delete "${v.name}"?`)) remove(v.id); }}
                title="Delete"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
