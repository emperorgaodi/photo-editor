/**
 * The Develop filmstrip (M6): a horizontal strip of the library's photos along
 * the bottom, so you can jump between shots without leaving Develop. It reuses
 * the same catalogue and cached thumbnails as the grid; clicking one opens it.
 * Draft copy pending owner taste sign-off.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { PointerEvent } from 'react';

import styles from '@/app/AppShell.module.css';
import { openStoredPhoto } from '@/app/editPersistence';
import type { PhotoLoader } from '@/app/photoLoader';
import { useLibraryStore, type LibraryPhoto } from '@/store/libraryStore';
import { useThumbnailStore } from '@/store/thumbnailStore';
import {
  FILMSTRIP_MIN_HEIGHT,
  FILMSTRIP_MAX_HEIGHT,
  useUiStore,
} from '@/store/uiStore';

interface Props {
  loader: PhotoLoader;
}

/** One filmstrip thumbnail; requests its cached thumbnail on mount. */
function FilmstripItem({
  photo,
  isSelected,
  onSelect,
  onActivate,
}: {
  photo: LibraryPhoto;
  isSelected: boolean;
  onSelect: () => void;
  onActivate: () => void;
}) {
  const url = useThumbnailStore((state) => state.urls[photo.id]);
  const request = useThumbnailStore((state) => state.request);

  useEffect(() => {
    request(photo.id);
  }, [photo.id, request]);

  return (
    <button
      type="button"
      className={styles.filmstripItem}
      onClick={onSelect}
      onDoubleClick={onActivate}
      aria-pressed={isSelected}
      title={photo.name}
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
  const allPhotos = useLibraryStore((state) => state.photos);
  const activeFolder = useLibraryStore((state) => state.activeFolder);
  const photos = useMemo(
    () => (activeFolder === null ? allPhotos : allPhotos.filter((p) => (p.folder ?? '') === activeFolder)),
    [allPhotos, activeFolder],
  );
  const refresh = useLibraryStore((state) => state.refresh);
  const filmstripHeight = useUiStore((state) => state.filmstripHeight);
  const setFilmstripHeight = useUiStore((state) => state.setFilmstripHeight);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const module = useUiStore((state) => state.module);
  const setModule = useUiStore((state) => state.setModule);
  const selectedIds = useLibraryStore((state) => state.selectedIds);
  const setSelectedIds = useLibraryStore((state) => state.setSelectedIds);
  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id);
  };
  const selectPhoto = (id: string) => {
    setSelectedIds(new Set([id]));
    if (module === 'develop') openPhoto(id);
  };
  const activatePhoto = (id: string) => {
    setSelectedIds(new Set([id]));
    openPhoto(id);
    setModule('develop');
  };

  // Drag-from-top-edge to resize height.
  const drag = useRef<{ pointerId: number; startY: number; startHeight: number } | null>(null);

  function onHandlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointerId: event.pointerId, startY: event.clientY, startHeight: filmstripHeight };
  }

  function onHandlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    // Dragging up = bigger filmstrip (clientY decreases)
    const newHeight = state.startHeight - (event.clientY - state.startY);
    setFilmstripHeight(Math.max(FILMSTRIP_MIN_HEIGHT, Math.min(FILMSTRIP_MAX_HEIGHT, newHeight)));
  }

  function onHandlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    drag.current = null;
  }

  const content = photos.length === 0
    ? <span className={styles.panelNote}>No photos in the library yet.</span>
    : photos.map((photo) => (
        <FilmstripItem
          key={photo.id}
          photo={photo}
          isSelected={selectedIds.has(photo.id)}
          onSelect={() => selectPhoto(photo.id)}
          onActivate={() => activatePhoto(photo.id)}
        />
      ));

  return (
    <footer
      className={styles.filmstrip}
      aria-label="Filmstrip"
      style={{ height: filmstripHeight }}
    >
      <div
        className={styles.filmstripResizeHandle}
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize filmstrip"
        tabIndex={0}
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={onHandlePointerUp}
        onPointerCancel={onHandlePointerUp}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') { e.preventDefault(); setFilmstripHeight(filmstripHeight + 8); }
          if (e.key === 'ArrowDown') { e.preventDefault(); setFilmstripHeight(filmstripHeight - 8); }
        }}
      />
      {content}
    </footer>
  );
}
