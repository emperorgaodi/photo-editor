/**
 * The Develop filmstrip (M6): a horizontal strip of the library's photos along
 * the bottom, so you can jump between shots without leaving Develop. It reuses
 * the same catalogue and cached thumbnails as the grid; clicking one opens it.
 * Draft copy pending owner taste sign-off.
 */
import { useEffect, useMemo, useRef } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent } from 'react';

import styles from '@/app/AppShell.module.css';
import { useContextMenu, type ContextMenuItem } from '@/app/ContextMenu';
import { openStoredPhoto, pasteSettingsToSelection } from '@/app/editPersistence';
import { useEditStore } from '@/store/editStore';
import { isEditableTarget } from '@/app/viewInput';
import type { PhotoLoader } from '@/app/photoLoader';
import {
  PHOTO_DRAG_TYPE,
  useLibraryStore,
  visiblePhotos,
  type LibraryPhoto,
} from '@/store/libraryStore';
import { useThumbnailStore } from '@/store/thumbnailStore';
import { FILMSTRIP_MIN_HEIGHT, FILMSTRIP_MAX_HEIGHT, useUiStore } from '@/store/uiStore';

interface Props {
  loader: PhotoLoader;
}

/** One filmstrip thumbnail; requests its cached thumbnail on mount. */
function FilmstripItem({
  photo,
  isSelected,
  onSelect,
  onActivate,
  onDropPhoto,
  onContextMenu,
}: {
  photo: LibraryPhoto;
  isSelected: boolean;
  onSelect: (isToggle: boolean) => void;
  onActivate: () => void;
  onDropPhoto: (draggedId: string) => void;
  onContextMenu: (event: ReactMouseEvent) => void;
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
      onClick={(event) => onSelect(event.ctrlKey || event.metaKey)}
      onDoubleClick={onActivate}
      onContextMenu={onContextMenu}
      draggable
      onDragStart={(e) => e.dataTransfer.setData(PHOTO_DRAG_TYPE, photo.id)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        const dragged = e.dataTransfer.getData(PHOTO_DRAG_TYPE);
        if (dragged) onDropPhoto(dragged);
      }}
      aria-pressed={isSelected}
      title={photo.name}
    >
      {url ? (
        <img className={styles.filmstripThumb} src={url} alt="" loading="lazy" />
      ) : (
        <span className={styles.filmstripThumb} aria-hidden="true" />
      )}
      <span className={styles.filmstripHoverName} aria-hidden="true">
        {photo.name.replace(/\.[^.]+$/, '')}
      </span>
    </button>
  );
}

export function Filmstrip({ loader }: Props) {
  const allPhotos = useLibraryStore((state) => state.photos);
  const activeFolder = useLibraryStore((state) => state.activeFolder);
  const filter = useLibraryStore((state) => state.filter);
  const sort = useLibraryStore((state) => state.sort);
  const reorder = useLibraryStore((state) => state.reorder);
  const photos = useMemo(() => {
    const inFolder =
      activeFolder === null
        ? allPhotos
        : allPhotos.filter((p) => (p.folder ?? '') === activeFolder);
    return visiblePhotos(inFolder, filter, sort);
  }, [allPhotos, activeFolder, filter, sort]);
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
  const setAttributes = useLibraryStore((state) => state.setAttributes);
  const [contextMenu, openContextMenu] = useContextMenu();
  const clipboard = useEditStore((state) => state.clipboard);

  /** Right-click acts on the selection if the photo is in it, else on that photo. */
  const itemMenu = (photo: LibraryPhoto): ContextMenuItem[] => {
    const ids = selectedIds.has(photo.id) ? Array.from(selectedIds) : [photo.id];
    if (!selectedIds.has(photo.id)) setSelectedIds(new Set([photo.id]));
    const setAll = (patch: Parameters<typeof setAttributes>[1]) => {
      for (const id of ids) setAttributes(id, patch);
    };
    return [
      { label: 'Open', action: () => activatePhoto(photo.id) },
      { kind: 'separator' },
      { label: 'Pick', shortcut: 'P', action: () => setAll({ flag: 'pick' }) },
      { label: 'Reject', shortcut: 'X', action: () => setAll({ flag: 'reject' }) },
      { label: 'Unflag', shortcut: 'U', action: () => setAll({ flag: undefined }) },
      { kind: 'separator' },
      ...[1, 2, 3, 4, 5].map((n) => ({
        label: '★'.repeat(n),
        shortcut: String(n),
        action: () => setAll({ rating: n }),
      })),
      { label: 'No rating', shortcut: '0', action: () => setAll({ rating: undefined }) },
      { kind: 'separator' },
      {
        label: 'Paste settings',
        shortcut: 'Ctrl+Shift+V',
        disabled: !clipboard,
        action: () => void pasteSettingsToSelection(),
      },
    ];
  };
  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id);
  };
  const cursor = useRef<string | null>(null);
  const selectPhoto = (id: string, isToggle: boolean) => {
    cursor.current = id;
    if (isToggle) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
      return;
    }
    setSelectedIds(new Set([id]));
    if (module === 'develop') openPhoto(id);
  };

  // Left/Right arrows navigate to prev/next photo in develop mode (opens them).
  // Shift+Left/Right extends the selection without opening.
  useEffect(() => {
    if (module !== 'develop') return;
    const onKey = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      // Rate / flag the selected photo(s) without leaving Develop, as in Lightroom.
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const key = event.key.toLowerCase();
        const ids = useLibraryStore.getState().selectedIds;
        const flag = { p: 'pick', x: 'reject', u: undefined } as const;
        if (/^[0-5]$/.test(key)) {
          for (const id of ids) setAttributes(id, { rating: Number(key) || undefined });
          return;
        }
        if (key in flag) {
          for (const id of ids) setAttributes(id, { flag: flag[key as keyof typeof flag] });
          return;
        }
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const ids = photos.map((p) => p.id);
      const start = ids.indexOf(
        cursor.current ?? [...useLibraryStore.getState().selectedIds][0] ?? '',
      );
      if (start < 0) return;
      event.preventDefault();
      const nextIdx = Math.min(
        ids.length - 1,
        Math.max(0, start + (event.key === 'ArrowRight' ? 1 : -1)),
      );
      const nextId = ids[nextIdx]!;
      cursor.current = nextId;
      if (event.shiftKey) {
        setSelectedIds((prev) => new Set(prev).add(nextId));
      } else {
        setSelectedIds(new Set([nextId]));
        openPhoto(nextId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [module, photos, setSelectedIds, setAttributes]);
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
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: filmstripHeight,
    };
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

  const content =
    photos.length === 0 ? (
      <span className={styles.panelNote}>No photos in the library yet.</span>
    ) : (
      photos.map((photo) => (
        <FilmstripItem
          key={photo.id}
          photo={photo}
          isSelected={selectedIds.has(photo.id)}
          onSelect={(isToggle) => selectPhoto(photo.id, isToggle)}
          onActivate={() => activatePhoto(photo.id)}
          onContextMenu={(e) => openContextMenu(e, itemMenu(photo))}
          onDropPhoto={(dragged) =>
            reorder(
              dragged,
              photo.id,
              photos.map((p) => p.id),
            )
          }
        />
      ))
    );

  return (
    <footer className={styles.filmstrip} aria-label="Filmstrip" style={{ height: filmstripHeight }}>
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
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            setFilmstripHeight(filmstripHeight + 8);
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setFilmstripHeight(filmstripHeight - 8);
          }
        }}
      />
      {content}
      {contextMenu}
    </footer>
  );
}
