/**
 * The Develop filmstrip (M6): a horizontal strip of the library's photos along
 * the bottom, so you can jump between shots without leaving Develop. It reuses
 * the same catalogue and cached thumbnails as the grid; clicking one opens it.
 * Draft copy pending owner taste sign-off.
 */
import { useEffect } from 'react';

import styles from '@/app/AppShell.module.css';
import { openStoredPhoto } from '@/app/editPersistence';
import type { PhotoLoader } from '@/app/photoLoader';
import { useLibraryStore, type LibraryPhoto } from '@/store/libraryStore';
import { useThumbnailStore } from '@/store/thumbnailStore';

interface Props {
  loader: PhotoLoader;
}

/** One filmstrip thumbnail; requests its cached thumbnail on mount. */
function FilmstripItem({ photo, onOpen }: { photo: LibraryPhoto; onOpen: () => void }) {
  const url = useThumbnailStore((state) => state.urls[photo.id]);
  const request = useThumbnailStore((state) => state.request);

  useEffect(() => {
    request(photo.id);
  }, [photo.id, request]);

  return (
    <button
      type="button"
      className={styles.filmstripItem}
      onClick={onOpen}
      title={`Open ${photo.name}`}
    >
      {url ? (
        <img className={styles.filmstripThumb} src={url} alt="" loading="lazy" />
      ) : (
        <span className={styles.filmstripThumb} aria-hidden="true" />
      )}
    </button>
  );
}

export function Filmstrip({ loader }: Props) {
  const photos = useLibraryStore((state) => state.photos);
  const refresh = useLibraryStore((state) => state.refresh);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id);
  };

  if (photos.length === 0) {
    return (
      <footer className={styles.filmstrip} aria-label="Filmstrip">
        <span className={styles.panelNote}>No photos in the library yet.</span>
      </footer>
    );
  }

  return (
    <footer className={styles.filmstrip} aria-label="Filmstrip">
      {photos.map((photo) => (
        <FilmstripItem key={photo.id} photo={photo} onOpen={() => openPhoto(photo.id)} />
      ))}
    </footer>
  );
}
