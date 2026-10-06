/**
 * Collections sidebar panel for the Library (#85).
 * Manual collections let users group photos outside folder hierarchy.
 */
import styles from '@/app/AppShell.module.css';
import { useCollectionsStore } from '@/store/collectionsStore';

export function CollectionsPanel() {
  const collections = useCollectionsStore((state) => state.collections);
  const activeId = useCollectionsStore((state) => state.activeCollectionId);
  const createCollection = useCollectionsStore((state) => state.createCollection);
  const deleteCollection = useCollectionsStore((state) => state.deleteCollection);
  const renameCollection = useCollectionsStore((state) => state.renameCollection);
  const setActive = useCollectionsStore((state) => state.setActive);

  function handleCreate(): void {
    const name = window.prompt('Collection name');
    const trimmed = name?.trim();
    if (trimmed) createCollection(trimmed);
  }

  function handleRename(id: string, current: string): void {
    const name = window.prompt('Rename collection', current);
    const trimmed = name?.trim();
    if (trimmed) renameCollection(id, trimmed);
  }

  return (
    <div className={styles.collectionsPanel}>
      <button
        type="button"
        className={`${styles.folderItem} ${activeId === null ? styles.folderItemActive : ''}`}
        onClick={() => setActive(null)}
      >
        📁 All Photos
      </button>
      {collections.length > 0 && (
        <ul className={styles.collectionsList}>
          {collections.map((col) => (
            <li key={col.id} className={styles.collectionItem}>
              <button
                type="button"
                className={`${styles.collectionName} ${activeId === col.id ? styles.collectionNameActive : ''}`}
                onClick={() => setActive(activeId === col.id ? null : col.id)}
                title={`${col.name} — ${col.photoIds.length} photos`}
              >
                ☰ {col.name}
                <span className={styles.collectionCount}>{col.photoIds.length}</span>
              </button>
              <button
                type="button"
                className={styles.snapshotAction}
                onClick={() => handleRename(col.id, col.name)}
                title="Rename"
              >
                ✎
              </button>
              <button
                type="button"
                className={styles.snapshotAction}
                onClick={() => { if (window.confirm(`Delete "${col.name}"?`)) deleteCollection(col.id); }}
                title="Delete"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className={styles.collectionAddBtn} onClick={handleCreate}>
        + New collection
      </button>
    </div>
  );
}
