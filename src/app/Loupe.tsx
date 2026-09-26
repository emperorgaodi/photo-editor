/**
 * The Library loupe + cull surface (M6): a full-window single-photo view over
 * the grid. Opens on a tile's magnify button or the `E` key, shows a cached
 * ~1024px preview, and steps through the visible photos with the arrow keys.
 *
 * Culling shortcuts (Lightroom-style): `1`–`5` rate, `0` clears the rating,
 * `P` picks, `X` rejects, `U` clears the flag. A flag or reject auto-advances to
 * the next photo, and `N` jumps to the next unreviewed one — so a shoot can be
 * culled without leaving the keyboard. `Esc`/`E` closes. Draft copy pending
 * owner taste.
 */
import { useEffect, useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { getPreview } from '@/library/thumbnails';
import { nextUnreviewedIndex, useLibraryStore, type LibraryPhoto } from '@/store/libraryStore';

interface Props {
  photos: readonly LibraryPhoto[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  onOpenDevelop: (id: string) => void;
}

const CULL_STARS = [1, 2, 3, 4, 5] as const;

export function Loupe({ photos, index, onIndex, onClose, onOpenDevelop }: Props) {
  const photo = photos[index];
  const setAttributes = useLibraryStore((state) => state.setAttributes);
  const [url, setUrl] = useState<string | null>(null);

  // Load the cached preview as an object URL, revoking the previous one.
  useEffect(() => {
    if (!photo) return;
    let revoked = false;
    let objectUrl: string | null = null;
    void getPreview(photo.id).then((blob) => {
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

  // Navigation + culling shortcuts.
  useEffect(() => {
    if (!photo) return;
    const advance = () => {
      if (index < photos.length - 1) onIndex(index + 1);
    };
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key === 'escape' || key === 'e') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        advance();
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        onIndex(index - 1);
      } else if (key >= '1' && key <= '5') {
        event.preventDefault();
        setAttributes(photo.id, { rating: Number(key) });
      } else if (key === '0') {
        event.preventDefault();
        setAttributes(photo.id, { rating: undefined });
      } else if (key === 'p') {
        event.preventDefault();
        setAttributes(photo.id, { flag: 'pick' });
        advance();
      } else if (key === 'x') {
        event.preventDefault();
        setAttributes(photo.id, { flag: 'reject' });
        advance();
      } else if (key === 'u') {
        event.preventDefault();
        setAttributes(photo.id, { flag: undefined });
      } else if (key === 'n') {
        event.preventDefault();
        const next = nextUnreviewedIndex(photos, index);
        if (next >= 0) onIndex(next);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, photos, photo, onClose, onIndex, setAttributes]);

  if (!photo) return null;

  const rating = photo.rating ?? 0;

  return (
    <div className={styles.loupe} role="dialog" aria-label={`Loupe: ${photo.name}`}>
      <div className={styles.loupeBar}>
        <span className={styles.loupeName}>{photo.name}</span>
        <span className={styles.loupeCount}>
          {index + 1} / {photos.length}
        </span>
        <span className={styles.stars} role="group" aria-label="Rating">
          {CULL_STARS.map((star) => (
            <button
              key={star}
              type="button"
              className={styles.star}
              data-on={star <= rating}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
              aria-pressed={star <= rating}
              onClick={() =>
                setAttributes(photo.id, { rating: star === rating ? undefined : star })
              }
            >
              {star <= rating ? '★' : '☆'}
            </button>
          ))}
        </span>
        <button
          type="button"
          className={styles.geoButton}
          data-on={photo.flag === 'pick'}
          aria-pressed={photo.flag === 'pick'}
          onClick={() =>
            setAttributes(photo.id, { flag: photo.flag === 'pick' ? undefined : 'pick' })
          }
        >
          Pick
        </button>
        <button
          type="button"
          className={styles.geoButton}
          data-on={photo.flag === 'reject'}
          aria-pressed={photo.flag === 'reject'}
          onClick={() =>
            setAttributes(photo.id, { flag: photo.flag === 'reject' ? undefined : 'reject' })
          }
        >
          Reject
        </button>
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
