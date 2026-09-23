/**
 * The Library grid (M6, first cut): lists every catalogued photo and opens one in
 * Develop on click. Thumbnails arrive in the next M6 issue — for now each tile is
 * a neutral placeholder with the file name. Virtualisation is a follow-up (fine
 * until libraries get large).
 */
import { useEffect } from 'react';

import styles from '@/app/AppShell.module.css';
import { openStoredPhoto } from '@/app/editPersistence';
import type { PhotoLoader } from '@/app/photoLoader';
import { useLibraryStore } from '@/store/libraryStore';
import { useThumbnailStore } from '@/store/thumbnailStore';
import { useUiStore } from '@/store/uiStore';

interface Props {
  loader: PhotoLoader;
}

/** One grid tile: its thumbnail (once generated) plus the file name. */
function LibraryTile({ id, name, onOpen }: { id: string; name: string; onOpen: () => void }) {
  const url = useThumbnailStore((state) => state.urls[id]);
  const request = useThumbnailStore((state) => state.request);

  useEffect(() => {
    request(id);
  }, [id, request]);

  return (
    <button type="button" className={styles.libraryTile} onClick={onOpen} title={name}>
      {url ? (
        <img className={styles.libraryThumb} src={url} alt="" loading="lazy" />
      ) : (
        <span className={styles.libraryThumb} aria-hidden="true" />
      )}
      <span className={styles.libraryName}>{name}</span>
    </button>
  );
}

export function LibraryGrid({ loader }: Props) {
  const photos = useLibraryStore((state) => state.photos);
  const progress = useLibraryStore((state) => state.progress);
  const refresh = useLibraryStore((state) => state.refresh);
  const setModule = useUiStore((state) => state.setModule);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id).then(() => setModule('develop'));
  };

  if (photos.length === 0 && !progress) {
    return (
      <div className={styles.libraryEmpty}>
        <p className={styles.centerHint}>No photos yet. Import some to get started.</p>
      </div>
    );
  }

  return (
    <div className={styles.libraryScroll}>
      {progress && (
        <p className={styles.panelNote} role="status">
          Importing… {progress.done} / {progress.total}
        </p>
      )}
      <ul className={styles.libraryGrid} aria-label="Photo grid">
        {photos.map((photo) => (
          <li key={photo.id}>
            <LibraryTile id={photo.id} name={photo.name} onOpen={() => openPhoto(photo.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}
