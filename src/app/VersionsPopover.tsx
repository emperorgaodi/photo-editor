/**
 * Versions control in the top bar (idx56): save the current edits as a named
 * snapshot, then list, restore, rename or delete them. Distinct from undo —
 * versions persist across the session and a reload.
 *
 * All user-facing wording here is draft copy awaiting the owner's approval.
 */
import { useEffect, useRef, useState } from 'react';
import styles from '@/app/VersionsPopover.module.css';
import { useVersionStore } from '@/store/versionStore';
import { useViewStore } from '@/store/viewStore';

function formatDate(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function VersionsPopover() {
  const versions = useVersionStore((state) => state.versions);
  const create = useVersionStore((state) => state.create);
  const rename = useVersionStore((state) => state.rename);
  const remove = useVersionStore((state) => state.remove);
  const restore = useVersionStore((state) => state.restore);
  const hasImage = useViewStore((state) => state.image !== null);
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  // Keep this prompt copy in sync with the Mod+Shift+S handler in AppShell.
  function handleSave(): void {
    const name = window.prompt('Name this version');
    const trimmed = name?.trim();
    if (trimmed) create(trimmed);
  }

  function handleRename(id: string, current: string): void {
    const name = window.prompt('Rename version', current);
    const trimmed = name?.trim();
    if (trimmed) rename(id, trimmed);
  }

  function handleDelete(id: string): void {
    if (window.confirm('Delete this version?')) remove(id);
  }

  return (
    <div className={styles.wrap} ref={wrapRef}>
      <button
        type="button"
        className={styles.trigger}
        aria-haspopup="true"
        aria-expanded={isOpen}
        disabled={!hasImage}
        onClick={() => setIsOpen((open) => !open)}
      >
        Versions
      </button>

      {isOpen && (
        <div className={styles.popover} role="dialog" aria-label="Versions">
          <button type="button" className={styles.saveButton} onClick={handleSave}>
            Save version…
          </button>

          {versions.length === 0 ? (
            <p className={styles.empty}>No versions yet.</p>
          ) : (
            <ul className={styles.list}>
              {versions.map((version) => (
                <li key={version.id} className={styles.item}>
                  <div className={styles.itemMain}>
                    <span className={styles.name} title={version.name}>
                      {version.name}
                    </span>
                    <span className={styles.date}>{formatDate(version.createdAt)}</span>
                  </div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.action}
                      onClick={() => restore(version.id)}
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      className={styles.action}
                      onClick={() => handleRename(version.id, version.name)}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className={`${styles.action} ${styles.danger}`}
                      onClick={() => handleDelete(version.id)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
