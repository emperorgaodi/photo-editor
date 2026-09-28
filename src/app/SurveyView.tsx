/**
 * Survey / compare mode (M6, Aftershoot-style): shows the photos of one
 * near-duplicate stack side by side at a large size so you can pick the keeper.
 * Each frame has a rating + pick/reject and a "Keep only this" shortcut that
 * picks it and rejects the rest of the stack. Draft copy pending owner taste.
 */
import { useEffect } from 'react';

import styles from '@/app/AppShell.module.css';
import { useLibraryStore, type LibraryPhoto } from '@/store/libraryStore';
import { useThumbnailStore } from '@/store/thumbnailStore';

interface Props {
  /** Ids of the stack being compared. */
  ids: readonly string[];
  onClose: () => void;
}

const STARS = [1, 2, 3, 4, 5] as const;

/** One large compare frame with rating + pick/reject + "keep only this". */
function SurveyFrame({ photo, onKeepOnly }: { photo: LibraryPhoto; onKeepOnly: () => void }) {
  const url = useThumbnailStore((state) => state.urls[photo.id]);
  const request = useThumbnailStore((state) => state.request);
  const setAttributes = useLibraryStore((state) => state.setAttributes);
  const rating = photo.rating ?? 0;

  useEffect(() => {
    request(photo.id);
  }, [photo.id, request]);

  return (
    <div className={styles.surveyFrame} data-reject={photo.flag === 'reject'}>
      {url ? (
        <img className={styles.surveyImage} src={url} alt={photo.name} />
      ) : (
        <span className={styles.surveyImage} aria-hidden="true" />
      )}
      <div className={styles.surveyControls}>
        <span className={styles.stars} role="group" aria-label="Rating">
          {STARS.map((star) => (
            <button
              key={star}
              type="button"
              className={styles.star}
              data-on={star <= rating}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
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
          className={styles.flagButton}
          data-on={photo.flag === 'pick'}
          aria-label="Pick"
          onClick={() =>
            setAttributes(photo.id, { flag: photo.flag === 'pick' ? undefined : 'pick' })
          }
        >
          ✓
        </button>
        <button
          type="button"
          className={styles.flagButton}
          data-on={photo.flag === 'reject'}
          aria-label="Reject"
          onClick={() =>
            setAttributes(photo.id, { flag: photo.flag === 'reject' ? undefined : 'reject' })
          }
        >
          ✕
        </button>
        <button type="button" className={styles.geoButton} onClick={onKeepOnly}>
          Keep only this
        </button>
      </div>
    </div>
  );
}

export function SurveyView({ ids, onClose }: Props) {
  const photos = useLibraryStore((state) => state.photos);
  const setAttributes = useLibraryStore((state) => state.setAttributes);
  const members = ids
    .map((id) => photos.find((p) => p.id === id))
    .filter((p): p is LibraryPhoto => p !== undefined);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const keepOnly = (keepId: string) => {
    for (const photo of members) {
      setAttributes(photo.id, { flag: photo.id === keepId ? 'pick' : 'reject' });
    }
  };

  if (members.length === 0) return null;

  return (
    <div className={styles.survey} role="dialog" aria-label="Compare similar photos">
      <div className={styles.loupeBar}>
        <span className={styles.loupeName}>Compare {members.length} similar photos</span>
        <button
          type="button"
          className={styles.geoButton}
          onClick={onClose}
          aria-label="Close compare"
        >
          Done
        </button>
      </div>
      <div className={styles.surveyGrid}>
        {members.map((photo) => (
          <SurveyFrame key={photo.id} photo={photo} onKeepOnly={() => keepOnly(photo.id)} />
        ))}
      </div>
    </div>
  );
}
