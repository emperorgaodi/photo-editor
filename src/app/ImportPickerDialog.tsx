import { useState } from 'react';
import { createPortal } from 'react-dom';

import styles from '@/app/AppShell.module.css';
import { looksLikeImage } from '@/library/importPhotos';

interface Props {
  folder: string;
  files: readonly File[];
  onImport: (files: File[]) => void;
  onCancel: () => void;
}

/** Lets the user pick which photos from a chosen folder to import. */
export function ImportPickerDialog({ folder, files, onImport, onCancel }: Props) {
  const images = files.filter(looksLikeImage);
  const [chosen, setChosen] = useState<ReadonlySet<File>>(() => new Set(images));
  const allChosen = chosen.size === images.length;

  const toggle = (file: File) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file); else next.add(file);
      return next;
    });

  return createPortal(
    <div className={styles.dialogOverlay} role="dialog" aria-modal="true" aria-label={`Import from ${folder}`}>
      <div className={`${styles.dialog} ${styles.importDialog}`}>
        <p className={styles.dialogTitle}>Import from “{folder}”</p>
        <label className={styles.importRow}>
          <input
            type="checkbox"
            checked={allChosen}
            onChange={() => setChosen(allChosen ? new Set() : new Set(images))}
          />
          {images.length} photo{images.length === 1 ? '' : 's'} found
        </label>
        <ul className={styles.importList}>
          {images.map((file) => (
            <li key={`${file.webkitRelativePath}${file.name}${file.lastModified}`}>
              <label className={styles.importRow}>
                <input type="checkbox" checked={chosen.has(file)} onChange={() => toggle(file)} />
                {file.name}
              </label>
            </li>
          ))}
        </ul>
        <div className={styles.dialogActions}>
          <button type="button" className={styles.geoButton} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className={styles.geoButton}
            disabled={chosen.size === 0}
            onClick={() => onImport(images.filter((f) => chosen.has(f)))}
          >
            Import {allChosen ? 'all' : chosen.size}
          </button>
        </div>
      </div>
    </div>,
    document.querySelector('[data-theme]') ?? document.body,
  );
}
