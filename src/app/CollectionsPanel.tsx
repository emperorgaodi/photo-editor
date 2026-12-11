/**
 * Collections sidebar panel for the Library (#85).
 * Manual collections let users group photos outside folder hierarchy.
 */
import styles from '@/app/AppShell.module.css';
import { useContextMenu, type ContextMenuItem } from '@/app/ContextMenu';
import { useCollectionsStore, smartAlbumMembers } from '@/store/collectionsStore';
import { useLibraryStore } from '@/store/libraryStore';

export function CollectionsPanel() {
  const collections = useCollectionsStore((state) => state.collections);
  const activeId = useCollectionsStore((state) => state.activeCollectionId);
  const createCollection = useCollectionsStore((state) => state.createCollection);
  const createSmartAlbum = useCollectionsStore((state) => state.createSmartAlbum);
  const deleteCollection = useCollectionsStore((state) => state.deleteCollection);
  const renameCollection = useCollectionsStore((state) => state.renameCollection);
  const setActive = useCollectionsStore((state) => state.setActive);
  const photos = useLibraryStore((state) => state.photos);
  const [contextMenu, openContextMenu] = useContextMenu();

  function handleCreate(): void {
    const name = window.prompt('Collection name');
    const trimmed = name?.trim();
    if (trimmed) createCollection(trimmed);
  }

  function handleCreateSmart(): void {
    const name = window.prompt('Smart album name (e.g. "5-star picks")');
    const trimmed = name?.trim();
    if (!trimmed) return;
    const ratingStr = window.prompt('Minimum rating (1-5, leave blank for any)', '') ?? '';
    const flagStr = window.prompt('Flag filter: pick / reject / (blank for any)', '') ?? '';
    const minRating = ratingStr ? parseInt(ratingStr, 10) : undefined;
    const flag = flagStr === 'pick' || flagStr === 'reject' ? flagStr : undefined;
    createSmartAlbum(trimmed, {
      ...(minRating !== undefined && !isNaN(minRating) ? { minRating } : {}),
      ...(flag ? { flag } : {}),
    });
  }

  function handleRename(id: string, current: string): void {
    const name = window.prompt('Rename collection', current);
    const trimmed = name?.trim();
    if (trimmed) renameCollection(id, trimmed);
  }

  const newItems: ContextMenuItem[] = [
    { label: 'New collection…', action: handleCreate },
    { label: 'New smart album…', action: handleCreateSmart },
  ];

  return (
    <div className={styles.collectionsPanel} onContextMenu={(e) => openContextMenu(e, newItems)}>
      {contextMenu}
      {collections.length > 0 ? (
        <ul className={styles.collectionsList}>
          {collections.map((col) => {
            const count = col.criteria
              ? smartAlbumMembers(photos, col.criteria).length
              : col.photoIds.length;
            const icon = col.criteria ? '✦' : '☰';
            return (
              <li
                key={col.id}
                className={styles.collectionItem}
                onContextMenu={(e) => {
                  e.stopPropagation();
                  openContextMenu(e, [
                    { label: 'Show', action: () => setActive(col.id) },
                    ...(col.criteria
                      ? []
                      : [{ label: 'Rename…', action: () => handleRename(col.id, col.name) }]),
                    {
                      label: 'Delete…',
                      action: () => {
                        if (window.confirm(`Delete "${col.name}"?`)) deleteCollection(col.id);
                      },
                    },
                    { kind: 'separator' },
                    ...newItems,
                  ]);
                }}
              >
                <button
                  type="button"
                  className={`${styles.collectionName} ${activeId === col.id ? styles.collectionNameActive : ''}`}
                  onClick={() => setActive(activeId === col.id ? null : col.id)}
                  title={`${col.name} — ${count} photos${col.criteria ? ' (smart album)' : ''}`}
                >
                  {icon} {col.name}
                  <span className={styles.collectionCount}>{count}</span>
                </button>
                {!col.criteria && (
                  <button
                    type="button"
                    className={styles.snapshotAction}
                    onClick={() => handleRename(col.id, col.name)}
                    title="Rename"
                  >
                    ✎
                  </button>
                )}
                <button
                  type="button"
                  className={styles.snapshotAction}
                  onClick={() => {
                    if (window.confirm(`Delete "${col.name}"?`)) deleteCollection(col.id);
                  }}
                  title="Delete"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.collectionEmptyHint}>Right-click to create a collection</p>
      )}
      <div className={styles.collectionsFooter}>
        <button
          type="button"
          className={styles.snapshotAction}
          onClick={handleCreate}
          title="New collection"
        >
          + Album
        </button>
        <button
          type="button"
          className={styles.snapshotAction}
          onClick={handleCreateSmart}
          title="New smart album"
        >
          + Smart
        </button>
      </div>
    </div>
  );
}
