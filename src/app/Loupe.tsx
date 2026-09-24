/**
 * The Library loupe (M6): a full-window single-photo view over the grid. Opens
 * on a tile's magnify button or the `E` key, shows the original scaled to fit,
 * and steps through the visible photos with the arrow keys. `Esc`/`E` closes;
 * a button opens the current photo in Develop. Draft copy pending owner taste.
 *
 * ponytail: loads the original blob straight into an <img> (the browser
 * downscales it) rather than caching a dedicated 1024px preview — upgrade to a
 * cached preview only if opening large originals feels slow.
 */
import { useEffect, useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { getBlob } from '@/library/db';
import type { LibraryPhoto } from '@/store/libraryStore';

interface Props {
  photos: readonly LibraryPhoto[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onOpenDevelop: (id: string) => void;
}

export function Loupe({ photos, index, onIndex, onClose, onOpenDevelop }: Props) {
  const photo = photos[index];
  const [url, setUrl] = useState<string | null>(null);

  // Load the current original as an object URL, revoking the previous one.
  useEffect(() => {
    if (!photo) return;
    let revoked = false;
    let objectUrl: string | null = null;
    void getBlob(photo.id).then((blob) => {
      if (revoked || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    });
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [photo]);

  // Arrow keys navigate; Esc or E closes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === 'escape' || key === 'e') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowRight' && index < photos.length - 1) {
        event.preventDefault();
        onIndex(index + 1);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        onIndex(index - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos.length, onClose, onIndex]);

  if (!photo) return null;

  return (
    <div className={styles.loupe} role="dialog" aria-label={`Loupe: ${photo.name}`}>
      <div className={styles.loupeBar}>
        <span className={styles.loupeName}>{photo.name}</span>
        <span className={styles.loupeCount}>
          {index + 1} / {photos.length}
        </span>
        <button type="button" className={styles.geoButton} onClick={() => onOpenDevelop(photo.id)}>
          Open in Develop
        </button>
        <button
          type="button"
          className={styles.geoButton}
          onClick={onClose}
          aria-label="Close loupe"
        >
          ✕
        </button>
      </div>
      <div className={styles.loupeStage}>
        <button
          type="button"
          className={styles.loupeNav}
          aria-label="Previous photo"
          disabled={index === 0}
          onClick={() => onIndex(index - 1)}
        >
          ‹
        </button>
        {url ? <img className={styles.loupeImage} src={url} alt={photo.name} /> : null}
        <button
          type="button"
          className={styles.loupeNav}
          aria-label="Next photo"
          disabled={index >= photos.length - 1}
          onClick={() => onIndex(index + 1)}
        >
          ›
        </button>
      </div>
    </div>
  );
}
