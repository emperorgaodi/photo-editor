import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import styles from '@/app/AppShell.module.css';
import { looksLikeImage } from '@/library/importPhotos';
import { thumbnailFromFile } from '@/library/thumbnails';

interface Props {
  folder: string;
  files: readonly File[];
  onImport: (files: File[]) => void;
  onCancel: () => void;
}

/** Lets the user pick which photos from a chosen folder to import. */
export function ImportPickerDialog({ folder, files, onImport, onCancel }: Props) {
  const images = useMemo(() => files.filter(looksLikeImage), [files]);
  const [chosen, setChosen] = useState<ReadonlySet<File>>(() => new Set(images));
  const allChosen = chosen.size === images.length;
  const someChosen = chosen.size > 0 && !allChosen;

  // Downscaled thumbnail URLs — revoked on unmount. Decoded one at a time so 20
  // full-resolution bitmaps never coexist (that spike was the lag/jank); each
  // tile fills in as its thumbnail is ready, placeholder until then.
  const [urls, setUrls] = useState<Map<File, string>>(() => new Map());
  useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    void (async () => {
      for (const file of images) {
        if (cancelled) break;
        const thumb = await thumbnailFromFile(file);
        if (cancelled) break;
        if (!thumb) continue;
        const url = URL.createObjectURL(thumb);
        created.push(url);
        setUrls((prev) => new Map(prev).set(file, url));
      }
    })();
    return () => {
      cancelled = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [images]);

  const toggle = (file: File) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });

  return createPortal(
    <div
      className={styles.dialogOverlay}
      role="dialog"
      aria-modal="true"
      aria-label={`Import from ${folder}`}
    >
      <div className={styles.importGridDialog}>
        {/* Header */}
        <div className={styles.importGridHeader}>
          <label className={styles.importSelectAll}>
            <input
              type="checkbox"
              checked={allChosen}
              ref={(el) => {
                if (el) el.indeterminate = someChosen;
              }}
              onChange={() => setChosen(allChosen ? new Set() : new Set(images))}
            />
            <span className={styles.importGridTitle}>Import from "{folder}"</span>
            <span className={styles.importGridCount}>
              {chosen.size} / {images.length} selected
            </span>
          </label>
        </div>

        {/* Grid */}
        <div className={styles.importGrid}>
          {images.map((file) => {
            const selected = chosen.has(file);
            return (
              <button
                key={`${file.webkitRelativePath}${file.name}${file.lastModified}`}
                type="button"
                className={`${styles.importTile} ${selected ? styles.importTileSelected : ''}`}
                onClick={() => toggle(file)}
                aria-pressed={selected}
                aria-label={file.name}
              >
                {urls.get(file) ? (
                  <img className={styles.importThumb} src={urls.get(file)} alt="" />
                ) : (
                  <span className={styles.importThumbPlaceholder} />
                )}
                <span className={styles.importTileName}>{file.name}</span>
                <span className={styles.importTileCheck} aria-hidden="true">
                  {selected ? '✓' : ''}
                </span>
              </button>
            );
          })}
        </div>

        {/* Footer */}
        <div className={styles.importGridFooter}>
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
