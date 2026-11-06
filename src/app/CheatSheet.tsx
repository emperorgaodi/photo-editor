/**
 * Keyboard shortcuts cheat sheet overlay (#51).
 * Press `?` to open; Esc or `?` again to close.
 */
import { useEffect, useRef } from 'react';
import styles from '@/app/CheatSheet.module.css';
import { getShortcuts } from '@/app/shortcuts';

interface Props {
  onClose: () => void;
}

export function CheatSheet({ onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    dlg.showModal();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === '?') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const shortcuts = getShortcuts();
  const groups = new Map<string, typeof shortcuts>();
  for (const s of shortcuts) {
    const list = groups.get(s.group) ?? [];
    list.push(s);
    groups.set(s.group, list);
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <h2 className={styles.title}>Keyboard shortcuts</h2>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className={styles.grid}>
          {Array.from(groups.entries()).map(([group, items]) => (
            <section key={group} className={styles.section}>
              <h3 className={styles.groupName}>{group}</h3>
              <ul className={styles.list}>
                {items.map((s) => (
                  <li key={s.label} className={styles.row}>
                    <span className={styles.rowLabel}>{s.label}</span>
                    <kbd className={styles.keys}>{s.keys}</kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
