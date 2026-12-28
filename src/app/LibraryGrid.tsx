/**
 * The Library grid (M6): lists catalogued photos with cached thumbnails, opens
 * one in Develop on click, and lets the user rate (0–5 stars) and flag (pick /
 * reject) each photo. A toolbar sorts and filters the grid. Virtualisation and a
 * loupe view are follow-ups (fine until libraries get large). Draft copy pending
 * owner taste sign-off.
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';

import styles from '@/app/AppShell.module.css';
import { openStoredPhoto } from '@/app/editPersistence';
import { Loupe } from '@/app/Loupe';
import type { PhotoLoader } from '@/app/photoLoader';
import { isEditableTarget } from '@/app/viewInput';
import { computeGridWindow } from '@/library/gridWindow';
import { ImportPickerDialog } from '@/app/ImportPickerDialog';
import { SurveyView } from '@/app/SurveyView';
import { isDirectoryPickerSupported, pickFolderFiles } from '@/library/importFolder';
import {
  addWatchedFolder,
  fileNameFromId,
  getWatchedFolders,
  removeWatchedFolder,
  getBlob,
  type WatchedFolder,
} from '@/library/db';
import { mergeHdr } from '@/io/hdrMerge';
import { stitchPanorama } from '@/io/panorama';
import { decodeInBackground } from '@/io/decoder';
import { encodeImage } from '@/io/export';
import { PHOTO_FILE_ACCEPT } from '@/io/imageFormat';
import {
  PHOTO_DRAG_TYPE,
  PHOTO_LABELS,
  useLibraryStore,
  visiblePhotos,
  type LibraryPhoto,
  type LibrarySort,
} from '@/store/libraryStore';
import { useBatchExportStore } from '@/store/batchExportStore';
import { CollectionsPanel } from '@/app/CollectionsPanel';
import { useContextMenu, type ContextMenuItem } from '@/app/ContextMenu';
import { useCollectionsStore, smartAlbumMembers } from '@/store/collectionsStore';
import { useThumbnailStore } from '@/store/thumbnailStore';
import { useUiStore } from '@/store/uiStore';

/** Recursively collects every File under a directory handle. */
async function collectDirFiles(dir: FileSystemDirectoryHandle): Promise<File[]> {
  const files: File[] = [];
  for await (const entry of (
    dir as unknown as { values: () => AsyncIterable<FileSystemHandle> }
  ).values()) {
    if (entry.kind === 'file') {
      files.push(await (entry as FileSystemFileHandle).getFile());
    } else {
      files.push(...(await collectDirFiles(entry as FileSystemDirectoryHandle)));
    }
  }
  return files;
}

interface Props {
  loader: PhotoLoader;
}

/** Single "Import" button with a small dropdown for files vs folder. */
function ImportButton({ onWatchAdded }: { onWatchAdded?: (f: WatchedFolder) => void }) {
  const importFiles = useLibraryStore((state) => state.importFiles);
  const setActiveFolder = useLibraryStore((state) => state.setActiveFolder);
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ name: string; files: File[] } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const onInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    setOpen(false);
    if (files.length > 0) void importFiles(files);
  };

  const onFolder = () => {
    setOpen(false);
    void pickFolderFiles().then((picked) => {
      if (picked && picked.files.length > 0) setPicked(picked);
    });
  };

  const onWatchFolder = () => {
    setOpen(false);
    const picker = (
      window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }
    ).showDirectoryPicker;
    if (!picker) return;
    void picker()
      .then(async (handle) => {
        const entry = await addWatchedFolder(handle);
        onWatchAdded?.(entry);
        const files = await collectDirFiles(handle);
        if (files.length > 0) setPicked({ name: handle.name, files });
      })
      .catch(() => {
        /* user cancelled */
      });
  };

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <div ref={wrapRef} className={styles.importDropdownWrap}>
      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_FILE_ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={onInput}
      />
      <button
        type="button"
        className={styles.importDropdownBtn}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        Import
      </button>
      {open && (
        <div className={styles.importDropdownMenu}>
          <button type="button" onClick={() => inputRef.current?.click()}>
            Files
          </button>
          {isDirectoryPickerSupported() && (
            <button type="button" onClick={onFolder}>
              Folder
            </button>
          )}
          {isDirectoryPickerSupported() && (
            <button type="button" onClick={onWatchFolder}>
              Watch Folder
            </button>
          )}
        </div>
      )}
      {picked && (
        <ImportPickerDialog
          folder={picked.name}
          files={picked.files}
          onCancel={() => setPicked(null)}
          onImport={(files) => {
            // Jump to the imported folder so the new photos are in view — otherwise
            // a different active folder (or filters) can hide a fresh import.
            void importFiles(files, picked.name).then(() => setActiveFolder(picked.name));
            setPicked(null);
          }}
        />
      )}
    </div>
  );
}

/** One grid tile: thumbnail (opens on click) plus name, rating and flag controls. */
function LibraryTile({
  photo,
  onOpen,
  onActivate,
  onLoupe,
  onRate,
  onFlag,
}: {
  photo: LibraryPhoto;
  onOpen: (event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => void;
  onActivate: () => void;
  onLoupe: () => void;
  onRate: (stars: number) => void;
  onFlag: (flag: 'pick' | 'reject' | undefined) => void;
}) {
  const url = useThumbnailStore((state) => state.urls[photo.id]);
  const request = useThumbnailStore((state) => state.request);

  useEffect(() => {
    request(photo.id);
  }, [photo.id, request]);

  return (
    <div className={styles.libraryTile}>
      <button
        type="button"
        className={styles.libraryOpen}
        onClick={onOpen}
        onDoubleClick={onActivate}
        aria-label={`Open ${photo.name}`}
      >
        {url ? (
          <img
            className={styles.libraryThumb}
            src={url}
            alt=""
            loading="lazy"
            onLoad={(e) => {
              const img = e.currentTarget;
              img.dataset.portrait = String(img.naturalHeight > img.naturalWidth);
            }}
          />
        ) : (
          <span className={styles.libraryThumb} aria-hidden="true" />
        )}
        {photo.format ? <span className={styles.formatBadge}>{photo.format}</span> : null}
        <div className={styles.tileHoverOverlay} aria-hidden="true">
          <span className={styles.tileOverlayName}>{photo.name.replace(/\.[^.]+$/, '')}</span>
        </div>
      </button>
      <button
        type="button"
        className={styles.loupeButton}
        aria-label={`View ${photo.name} in the loupe`}
        title="View (E)"
        onClick={onLoupe}
      >
        ⛶
      </button>
      {/* Interactive rating + flag controls (hover-revealed, outside the open button) */}
      <div className={styles.tileRatingStrip}>
        <div className={styles.tileStars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              className={styles.tileStar}
              data-on={String((photo.rating ?? 0) >= n)}
              onClick={(e) => {
                e.stopPropagation();
                onRate(photo.rating === n ? 0 : n);
              }}
              aria-label={`Rate ${n} star${n > 1 ? 's' : ''}`}
            >
              ★
            </button>
          ))}
        </div>
        <div className={styles.tileFlags}>
          <button
            type="button"
            className={styles.tileFlag}
            data-active={String(photo.flag === 'pick')}
            data-kind="pick"
            onClick={(e) => {
              e.stopPropagation();
              onFlag(photo.flag === 'pick' ? undefined : 'pick');
            }}
            aria-label="Pick"
          >
            P
          </button>
          <button
            type="button"
            className={styles.tileFlag}
            data-active={String(photo.flag === 'reject')}
            data-kind="reject"
            onClick={(e) => {
              e.stopPropagation();
              onFlag(photo.flag === 'reject' ? undefined : 'reject');
            }}
            aria-label="Reject"
          >
            X
          </button>
        </div>
      </div>
    </div>
  );
}

/** Tile widths the size slider offers (px column stride). */
const TILE_WIDTHS = [140, 180, 220, 280, 340] as const;
/** No persistent footer — info shows as a hover overlay inside the image. */
const META_HEIGHT = 0;

/** Tracks a scroll element's scrollTop and client size (for virtualisation). */
function useScrollMetrics(active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [metrics, setMetrics] = useState({ scrollTop: 0, width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () =>
      setMetrics({ scrollTop: el.scrollTop, width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener('scroll', update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', update);
    };
  }, [active]);
  return { ref, metrics };
}

export function LibraryGrid({ loader }: Props) {
  const photos = useLibraryStore((state) => state.photos);
  const progress = useLibraryStore((state) => state.progress);
  const sort = useLibraryStore((state) => state.sort);
  const filter = useLibraryStore((state) => state.filter);
  const setSort = useLibraryStore((state) => state.setSort);
  const setFilter = useLibraryStore((state) => state.setFilter);
  const refresh = useLibraryStore((state) => state.refresh);
  const applyCull = useLibraryStore((state) => state.applyCull);
  const deletePhotos = useLibraryStore((state) => state.deletePhotos);
  const deletedPhotos = useLibraryStore((state) => state.deletedPhotos);
  const restorePhotos = useLibraryStore((state) => state.restorePhotos);
  const permanentlyDeletePhotos = useLibraryStore((state) => state.permanentlyDeletePhotos);
  const createVirtualCopy = useLibraryStore((state) => state.createVirtualCopy);
  const setModule = useUiStore((state) => state.setModule);
  const exportProgress = useBatchExportStore((state) => state.progress);
  const runExport = useBatchExportStore((state) => state.run);
  const cancelExport = useBatchExportStore((state) => state.cancel);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Dropping image files anywhere on the Library imports them (Develop's PhotoOpener handles its own drops).
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length > 0) void useLibraryStore.getState().importFiles(files);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // #139: rescan watched folders whenever the tab regains focus
  useEffect(() => {
    const importFiles = useLibraryStore.getState().importFiles;
    const scan = async () => {
      const folders = await getWatchedFolders();
      for (const f of folders) {
        try {
          const perm = await (
            f.handle as unknown as { requestPermission: (d: object) => Promise<string> }
          ).requestPermission({ mode: 'read' });
          if (perm !== 'granted') continue;
          const files = await collectDirFiles(f.handle);
          if (files.length > 0) await importFiles(files, f.handle.name);
        } catch {
          /* handle no longer accessible */
        }
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void scan();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id).then(() => setModule('develop'));
  };

  const [mergeError, setMergeError] = useState<string | null>(null);
  const [watchedFolders, setWatchedFolders] = useState<WatchedFolder[]>([]);
  useEffect(() => {
    void getWatchedFolders().then(setWatchedFolders);
  }, []);

  /** Decodes blobs for the given ids, runs the merge, imports the result. */
  const mergeSelectedPhotos = async (mode: 'hdr' | 'pano', ids: string[]) => {
    setMergeError(null);
    try {
      const images = await Promise.all(
        ids.map(async (id) => {
          const blob = await getBlob(id);
          if (!blob) throw new Error(`Blob not found for ${id}`);
          const bitmap = await decodeInBackground(blob, fileNameFromId(id));
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
          canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
          return canvas.getContext('2d')!.getImageData(0, 0, bitmap.width, bitmap.height);
        }),
      );
      const merged = mode === 'hdr' ? mergeHdr(images) : stitchPanorama(images);
      const outBlob = await encodeImage(merged, {
        format: 'jpeg',
        quality: 0.95,
        colorSpace: 'srgb',
      });
      const label = mode === 'hdr' ? 'HDR Merge' : 'Panorama';
      const file = new File([outBlob], `${label} ${Date.now()}.jpg`, {
        type: 'image/jpeg',
        lastModified: Date.now(),
      });
      await useLibraryStore.getState().importFiles([file]);
      setSelectedIds(new Set());
    } catch (err) {
      setMergeError(err instanceof Error ? err.message : 'Merge failed');
    }
  };

  const handleAutoCull = () => {
    // Draft copy pending owner taste sign-off.
    if (
      !window.confirm(
        'Auto-cull: keep the sharpest of each duplicate group and reject blurry photos? (Existing flags are kept.)',
      )
    ) {
      return;
    }
    const flagged = applyCull();
    window.alert(
      flagged === 0
        ? 'Nothing to cull yet.'
        : `Flagged ${flagged} photo${flagged === 1 ? '' : 's'}.`,
    );
  };

  const [loupeIndex, setLoupeIndex] = useState<number | null>(null);
  const selectedIds = useLibraryStore((state) => state.selectedIds);
  const reorder = useLibraryStore((state) => state.reorder);
  const setSelectedIds = useLibraryStore((state) => state.setSelectedIds);
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
  const [spray, setSpray] = useState<string>('off');
  const [surveyIds, setSurveyIds] = useState<readonly string[] | null>(null);
  const [tileWidth, setTileWidth] = useState<number>(220);
  const [isBarExpanded, setIsBarExpanded] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [openFilter, setOpenFilter] = useState<
    'rating' | 'flag' | 'label' | 'sort' | 'search' | null
  >(null);
  const filterBarRef = useRef<HTMLDivElement>(null);
  const setAttributes = useLibraryStore((state) => state.setAttributes);
  const [contextMenu, openContextMenu] = useContextMenu();
  const collections = useCollectionsStore((state) => state.collections);

  /** Right-click acts on the selection if the tile is in it, else selects just that tile. */
  const tileMenu = (photo: LibraryPhoto, index: number): ContextMenuItem[] => {
    const ids = selectedIds.has(photo.id) ? Array.from(selectedIds) : [photo.id];
    if (!selectedIds.has(photo.id)) {
      setSelectedIds(new Set([photo.id]));
      anchorRef.current = cursorRef.current = photo.id;
    }
    const setAll = (patch: Parameters<typeof setAttributes>[1]) => {
      for (const id of ids) setAttributes(id, patch);
    };
    const many = ids.length > 1;
    return [
      {
        label: 'Open in Develop',
        shortcut: 'Enter',
        disabled: many,
        action: () => openPhoto(photo.id),
      },
      { label: 'View in Loupe', shortcut: 'E', action: () => setLoupeIndex(index) },
      ...(many
        ? [{ label: 'Compare', shortcut: 'C', action: () => setSurveyIds(ids.slice(0, 2)) }]
        : []),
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
      ...collections
        .filter((c) => !c.criteria)
        .map((c) => ({
          label: `Add to “${c.name}”`,
          action: () => {
            for (const id of ids) useCollectionsStore.getState().addPhoto(c.id, id);
          },
        })),
      {
        label: 'Create virtual copy',
        disabled: many,
        action: () => void createVirtualCopy(photo.id),
      },
      { kind: 'separator' },
      {
        label: many ? `Remove ${ids.length} photos…` : 'Remove from library…',
        shortcut: 'Del',
        action: () => setPendingDelete(ids),
      },
    ];
  };

  // Anchor for shift-range selection; cursor is the item arrow keys move from.
  const anchorRef = useRef<string | null>(null);
  const cursorRef = useRef<string | null>(null);

  /** Set of ids spanning `fromId`..`toId` in current display order. */
  const selectRange = (fromId: string, toId: string): Set<string> => {
    const ids = displayedPhotos.map((p) => p.id);
    const i = ids.indexOf(fromId);
    const j = ids.indexOf(toId);
    if (i === -1 || j === -1) return new Set([toId]);
    const [lo, hi] = i < j ? [i, j] : [j, i];
    return new Set(ids.slice(lo, hi + 1));
  };

  const handleTileClick = (id: string, mods: { toggle: boolean; range: boolean }) => {
    if (spray === 'off') {
      cursorRef.current = id;
      if (mods.range && anchorRef.current) {
        setSelectedIds(selectRange(anchorRef.current, id));
      } else if (mods.toggle) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        anchorRef.current = id;
      } else {
        setSelectedIds(new Set([id]));
        anchorRef.current = id;
      }
    } else if (spray === 'pick' || spray === 'reject') {
      setAttributes(id, { flag: spray });
    } else {
      setAttributes(id, { rating: Number(spray) || undefined });
    }
  };

  useEffect(() => {
    if (!openFilter) return;
    const handler = (e: MouseEvent) => {
      if (filterBarRef.current && !filterBarRef.current.contains(e.target as Node))
        setOpenFilter(null);
    };
    document.addEventListener('mousedown', handler, { capture: true });
    return () => document.removeEventListener('mousedown', handler, { capture: true });
  }, [openFilter]);

  const activeCollectionId = useCollectionsStore((state) => state.activeCollectionId);
  const activeCollection = useCollectionsStore((state) =>
    state.collections.find((c) => c.id === state.activeCollectionId),
  );
  const setActiveCollection = useCollectionsStore((state) => state.setActive);

  const allShown = visiblePhotos(photos, filter, sort);
  const collectionFiltered =
    activeCollectionId && activeCollection
      ? (() => {
          const ids = new Set(
            activeCollection.criteria
              ? smartAlbumMembers(photos, activeCollection.criteria)
              : activeCollection.photoIds,
          );
          return allShown.filter((p) => ids.has(p.id));
        })()
      : allShown;
  const shown = searchText
    ? collectionFiltered.filter((p) => {
        const terms = searchText.trim().split(/\s+/);
        return terms.every((term) => {
          const fieldMatch = term.match(/^(\w+):([><=]?)(\S+)$/);
          if (fieldMatch) {
            const [, field, op, val] = fieldMatch;
            if (field === 'rating') {
              const r = p.rating ?? 0;
              const n = parseFloat(val ?? '0');
              return op === '>' ? r > n : op === '<' ? r < n : r === n;
            }
            if (field === 'flag') return p.flag === val;
            if (field === 'label') return p.label === val;
            if (field === 'format')
              return (p.format ?? '').toLowerCase() === (val ?? '').toLowerCase();
            if (field === 'date' && val) return p.name.includes(val);
          }
          return p.name.toLowerCase().includes(term.toLowerCase());
        });
      })
    : collectionFiltered;

  const folders = useMemo(() => {
    const seen = new Set<string>();
    for (const p of photos) if (p.folder) seen.add(p.folder);
    return Array.from(seen).sort();
  }, [photos]);
  const activeFolder = useLibraryStore((state) => state.activeFolder);
  const setActiveFolder = useLibraryStore((state) => state.setActiveFolder);
  const folderFiltered = useMemo(() => {
    if (activeFolder === null) return shown;
    return shown.filter((p) => (p.folder ?? '') === activeFolder);
  }, [shown, activeFolder]);

  const displayedPhotos = folderFiltered;

  // Edit menu → Select All / Deselect All.
  useEffect(() => {
    const selectAll = () => setSelectedIds(new Set(displayedPhotos.map((p) => p.id)));
    const deselectAll = () => setSelectedIds(new Set());
    document.addEventListener('lumina:selectAll', selectAll);
    document.addEventListener('lumina:deselectAll', deselectAll);
    return () => {
      document.removeEventListener('lumina:selectAll', selectAll);
      document.removeEventListener('lumina:deselectAll', deselectAll);
    };
  }, [displayedPhotos]);
  const { ref: viewportRef, metrics } = useScrollMetrics(photos.length > 0);

  // Ctrl+scroll to resize thumbnail grid.
  const hasPhotos = photos.length > 0;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setTileWidth((prev) => {
        const idx = TILE_WIDTHS.indexOf(prev as (typeof TILE_WIDTHS)[number]);
        const dir = e.deltaY > 0 ? -1 : 1;
        return TILE_WIDTHS[Math.max(0, Math.min(TILE_WIDTHS.length - 1, idx + dir))] ?? prev;
      });
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [hasPhotos]); // re-attach when photos appear
  const columnWidth =
    metrics.width > 0
      ? metrics.width / Math.max(1, Math.floor(metrics.width / tileWidth))
      : tileWidth;
  const rowHeight = Math.round((columnWidth * 2) / 3) + META_HEIGHT;
  const grid = computeGridWindow({
    itemCount: displayedPhotos.length,
    containerWidth: metrics.width,
    viewportHeight: metrics.height,
    scrollTop: metrics.scrollTop,
    tileWidth,
    rowHeight,
  });
  const windowed = displayedPhotos.slice(grid.startIndex, grid.endIndex);

  // Loupe: `E` opens the first visible photo; per-tile buttons open a specific one.
  const loupeStart = grid.startIndex;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (event.key === 'Delete' || event.key === 'Backspace') {
        const targets = selectedIds.size > 0 ? Array.from(selectedIds) : [];
        if (targets.length > 0) {
          event.preventDefault();
          setPendingDelete(targets);
        }
        return;
      }
      const key = event.key.toLowerCase();
      // Standard grid shortcuts (Lightroom-style); overlays handle their own keys.
      if (loupeIndex === null && surveyIds === null && !event.altKey) {
        const mod = event.ctrlKey || event.metaKey;
        if (mod && key === 'a') {
          event.preventDefault();
          setSelectedIds(new Set(displayedPhotos.map((p) => p.id)));
          return;
        }
        if (mod) return;
        if (event.key === 'Escape' && selectedIds.size > 0) {
          setSelectedIds(new Set());
          return;
        }
        if (event.key === 'Enter' && selectedIds.size === 1) {
          event.preventDefault();
          openPhoto([...selectedIds][0]!);
          return;
        }
        if (selectedIds.size > 0) {
          if (/^[0-5]$/.test(key)) {
            for (const id of selectedIds) setAttributes(id, { rating: Number(key) || undefined });
            return;
          }
          const flag = { p: 'pick', x: 'reject', u: undefined } as const;
          if (key in flag) {
            for (const id of selectedIds)
              setAttributes(id, { flag: flag[key as keyof typeof flag] });
            return;
          }
        }
      }
      if (key === 'g') {
        // Grid mode — close any open overlay
        if (loupeIndex !== null || surveyIds !== null) {
          event.preventDefault();
          setLoupeIndex(null);
          setSurveyIds(null);
        }
        return;
      }
      if (key === 'c') {
        // Compare mode — 2-up with first 2 selected
        if (selectedIds.size >= 2) {
          event.preventDefault();
          setSurveyIds(Array.from(selectedIds).slice(0, 2));
        }
        return;
      }
      if (key === 'n') {
        // Survey mode — all selected
        if (selectedIds.size >= 2) {
          event.preventDefault();
          setSurveyIds(Array.from(selectedIds));
        }
        return;
      }
      if (key !== 'e') return;
      if (loupeIndex !== null || displayedPhotos.length === 0) return;
      event.preventDefault();
      setLoupeIndex(loupeStart);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openPhoto is a fresh closure each render
  }, [
    loupeIndex,
    surveyIds,
    displayedPhotos,
    loupeStart,
    selectedIds,
    setSurveyIds,
    setAttributes,
  ]);

  // Arrow keys move the selection cursor; hold Shift to extend the range.
  useEffect(() => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -grid.columns,
      ArrowDown: grid.columns,
    };
    const onKey = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return;
      if (loupeIndex !== null || surveyIds !== null || spray !== 'off') return;
      const step = steps[event.key];
      if (step === undefined || displayedPhotos.length === 0) return;
      event.preventDefault();
      const ids = displayedPhotos.map((p) => p.id);
      const cur = cursorRef.current ?? anchorRef.current;
      const curIdx = cur ? ids.indexOf(cur) : -1;
      // First keypress with no cursor lands on the first tile; else move by step.
      const next = Math.max(0, Math.min(ids.length - 1, curIdx === -1 ? 0 : curIdx + step));
      const nextId = ids[next]!;
      cursorRef.current = nextId;
      if (event.shiftKey) {
        if (!anchorRef.current) anchorRef.current = nextId;
        setSelectedIds(selectRange(anchorRef.current, nextId));
      } else {
        anchorRef.current = nextId;
        setSelectedIds(new Set([nextId]));
      }
      // Keep the cursor row in view (the grid is virtualised).
      const el = viewportRef.current;
      if (el && grid.columns > 0) {
        const top = Math.floor(next / grid.columns) * rowHeight;
        if (top < el.scrollTop) el.scrollTop = top;
        else if (top + rowHeight > el.scrollTop + el.clientHeight)
          el.scrollTop = top + rowHeight - el.clientHeight;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedPhotos, grid.columns, rowHeight, loupeIndex, surveyIds, spray, setSelectedIds]);

  const hasUnsorted = folders.length > 0 && photos.some((p) => !p.folder);

  if (photos.length === 0 && !progress) {
    return (
      <div className={styles.libraryPane}>
        <div className={styles.libraryFilterBar}>
          <span className={styles.filterSep} />
        </div>
        <div className={styles.libraryBody}>
          <nav className={styles.folderTree} aria-label="Folders">
            <ImportButton />
            <button type="button" className={`${styles.folderItem} ${styles.folderItemActive}`}>
              All Photos
            </button>
            <div className={styles.folderSectionLabel}>Collections</div>
            <CollectionsPanel />
          </nav>
          <div className={styles.gridViewport}>
            <p className={styles.centerHint}>No photos yet — import some to get started.</p>
            {showRecentlyDeleted && (
              <div
                className={styles.dialogOverlay}
                role="dialog"
                aria-modal="true"
                aria-label="Recently Deleted"
              >
                <div className={styles.dialog} style={{ maxWidth: 480, width: '90vw' }}>
                  <p className={styles.dialogTitle}>Recently Deleted ({deletedPhotos.length})</p>
                  <ul
                    style={{
                      listStyle: 'none',
                      padding: 0,
                      margin: '0 0 var(--s-3)',
                      maxHeight: 280,
                      overflowY: 'auto',
                    }}
                  >
                    {deletedPhotos.map((p) => (
                      <li
                        key={p.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 'var(--s-2)',
                          padding: 'var(--s-1) 0',
                          borderBottom: '1px solid var(--c-border)',
                        }}
                      >
                        <span
                          style={{
                            flex: 1,
                            fontSize: 'var(--fs-xs)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.name}
                        </span>
                        <button
                          type="button"
                          className={styles.snapshotAction}
                          onClick={() => void restorePhotos([p.id])}
                        >
                          Restore
                        </button>
                        <button
                          type="button"
                          className={styles.snapshotAction}
                          style={{ color: 'var(--c-danger)' }}
                          onClick={() => {
                            if (window.confirm(`Permanently delete "${p.name}"?`))
                              void permanentlyDeletePhotos([p.id]);
                          }}
                        >
                          Delete
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.dialogActions}>
                    <button
                      type="button"
                      className={styles.geoButton}
                      onClick={() => setShowRecentlyDeleted(false)}
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.libraryPane}>
      {/* ── Filter bar (Option C: folder title + quiet icon buttons) ── */}
      <div className={styles.libraryFilterBar} ref={filterBarRef}>
        <span className={styles.filterTitle}>
          {activeCollectionId
            ? (activeCollection?.name ?? 'Collection')
            : activeFolder !== null
              ? activeFolder || 'Unsorted'
              : 'All Photos'}
        </span>
        <span className={styles.filterCount}>
          {displayedPhotos.length}
          {progress ? ` (${progress.done}/${progress.total})` : ''}
        </span>
        <span style={{ flex: 1 }} />
        <div className={styles.filterIconGroup}>
          {/* Rating */}
          <div className={styles.filterIconWrap}>
            <button
              type="button"
              className={`${styles.filterIconBtn} ${filter.minRating > 0 ? styles.filterIconBtnOn : ''}`}
              onClick={() => setOpenFilter(openFilter === 'rating' ? null : 'rating')}
              title="Filter by rating"
            >
              ★
            </button>
            {openFilter === 'rating' && (
              <div className={styles.filterPopover}>
                {([0, 1, 2, 3, 4, 5] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className={`${styles.filterPopoverItem} ${filter.minRating === r ? styles.filterPopoverItemOn : ''}`}
                    onClick={() => {
                      setFilter({ minRating: r });
                      setOpenFilter(null);
                    }}
                  >
                    {r === 0 ? 'Any rating' : '★'.repeat(r) + '+'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Flag */}
          <div className={styles.filterIconWrap}>
            <button
              type="button"
              className={`${styles.filterIconBtn} ${filter.flag !== 'all' ? styles.filterIconBtnOn : ''}`}
              onClick={() => setOpenFilter(openFilter === 'flag' ? null : 'flag')}
              title="Filter by flag"
            >
              ⚑
            </button>
            {openFilter === 'flag' && (
              <div className={styles.filterPopover}>
                {(['all', 'pick', 'reject'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`${styles.filterPopoverItem} ${filter.flag === f ? styles.filterPopoverItemOn : ''}`}
                    onClick={() => {
                      setFilter({ flag: f });
                      setOpenFilter(null);
                    }}
                  >
                    {f === 'all' ? 'All' : f === 'pick' ? '✓ Picks' : '✕ Rejects'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Label */}
          <div className={styles.filterIconWrap}>
            <button
              type="button"
              className={`${styles.filterIconBtn} ${filter.label !== 'all' ? styles.filterIconBtnOn : ''}`}
              onClick={() => setOpenFilter(openFilter === 'label' ? null : 'label')}
              title="Filter by label"
            >
              ◉
            </button>
            {openFilter === 'label' && (
              <div className={styles.filterPopover}>
                <button
                  type="button"
                  className={`${styles.filterPopoverItem} ${filter.label === 'all' ? styles.filterPopoverItemOn : ''}`}
                  onClick={() => {
                    setFilter({ label: 'all' });
                    setOpenFilter(null);
                  }}
                >
                  All
                </button>
                <button
                  type="button"
                  className={`${styles.filterPopoverItem} ${filter.label === 'none' ? styles.filterPopoverItemOn : ''}`}
                  onClick={() => {
                    setFilter({ label: 'none' });
                    setOpenFilter(null);
                  }}
                >
                  None
                </button>
                {PHOTO_LABELS.map((lbl) => (
                  <button
                    key={lbl.name}
                    type="button"
                    className={`${styles.filterPopoverItem} ${filter.label === lbl.name ? styles.filterPopoverItemOn : ''}`}
                    onClick={() => {
                      setFilter({ label: lbl.name });
                      setOpenFilter(null);
                    }}
                  >
                    <span
                      style={{
                        display: 'inline-block',
                        width: 8,
                        height: 8,
                        borderRadius: '50%',
                        background: lbl.color,
                        marginRight: 4,
                      }}
                    />
                    {lbl.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Sort */}
          <div className={styles.filterIconWrap}>
            <button
              type="button"
              className={styles.filterIconBtn}
              onClick={() => setOpenFilter(openFilter === 'sort' ? null : 'sort')}
              title="Sort"
            >
              ⇅
            </button>
            {openFilter === 'sort' && (
              <div className={styles.filterPopover}>
                {(['custom', 'newest', 'name', 'rating', 'sharpness'] as LibrarySort[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    className={`${styles.filterPopoverItem} ${sort === s ? styles.filterPopoverItemOn : ''}`}
                    onClick={() => {
                      setSort(s);
                      setOpenFilter(null);
                    }}
                  >
                    {s === 'custom'
                      ? 'Custom order'
                      : s === 'newest'
                        ? 'Newest edited'
                        : s === 'name'
                          ? 'Name'
                          : s === 'rating'
                            ? 'Rating'
                            : 'Sharpness'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Search */}
          <div className={styles.filterIconWrap}>
            <button
              type="button"
              className={`${styles.filterIconBtn} ${searchText ? styles.filterIconBtnOn : ''}`}
              onClick={() => setOpenFilter(openFilter === 'search' ? null : 'search')}
              title="Search"
            >
              ⌕
            </button>
            {openFilter === 'search' && (
              <div className={`${styles.filterPopover} ${styles.filterPopoverSearch}`}>
                <input
                  type="search"
                  className={styles.filterSearch}
                  placeholder="Search…"
                  value={searchText}
                  autoFocus
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setOpenFilter(null);
                  }}
                  aria-label="Search photos"
                />
              </div>
            )}
          </div>
          {/* More / expanded */}
          <button
            type="button"
            className={styles.filterIconBtn}
            onClick={() => setIsBarExpanded((v) => !v)}
            aria-expanded={isBarExpanded}
            title={isBarExpanded ? 'Collapse options' : 'More options'}
          >
            {isBarExpanded ? '▴' : '⋯'}
          </button>
        </div>
      </div>

      {/* ── Expanded controls (hidden by default) ── */}
      {isBarExpanded && (
        <div className={styles.libraryBarExpanded}>
          <label className={styles.barControl}>
            Sort
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as LibrarySort)}
              className={styles.barSelect}
            >
              <option value="custom">Custom order</option>
              <option value="newest">Newest edited</option>
              <option value="name">Name</option>
              <option value="rating">Rating</option>
              <option value="sharpness">Sharpness</option>
            </select>
          </label>
          <label className={styles.barControl}>
            Rating
            <select
              value={filter.minRating}
              onChange={(event) => setFilter({ minRating: Number(event.target.value) })}
              className={styles.barSelect}
            >
              <option value={0}>All</option>
              <option value={1}>★+</option>
              <option value={2}>★★+</option>
              <option value={3}>★★★+</option>
            </select>
          </label>
          <label className={styles.barControl}>
            Flag
            <select
              value={filter.flag}
              onChange={(event) =>
                setFilter({ flag: event.target.value as 'all' | 'pick' | 'reject' })
              }
              className={styles.barSelect}
            >
              <option value="all">All</option>
              <option value="pick">Picks</option>
              <option value="reject">Rejects</option>
            </select>
          </label>
          <label className={styles.barControl}>
            Label
            <select
              value={filter.label}
              onChange={(event) => setFilter({ label: event.target.value })}
              className={styles.barSelect}
            >
              <option value="all">All</option>
              <option value="none">None</option>
              {PHOTO_LABELS.map((label) => (
                <option key={label.name} value={label.name}>
                  {label.name}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.barControl}>
            <input
              type="checkbox"
              checked={filter.hideBlurry ?? false}
              onChange={(event) => setFilter({ hideBlurry: event.target.checked })}
            />
            Hide blurry
          </label>
          <label className={styles.barControl}>
            Spray
            <select
              value={spray}
              onChange={(event) => setSpray(event.target.value)}
              className={styles.barSelect}
            >
              <option value="off">Off</option>
              <option value="pick">Pick</option>
              <option value="reject">Reject</option>
              <option value="1">★1</option>
              <option value="2">★2</option>
              <option value="3">★3</option>
              <option value="4">★4</option>
              <option value="5">★5</option>
            </select>
          </label>
          <label className={styles.barControl}>
            Size
            <input
              type="range"
              min={0}
              max={TILE_WIDTHS.length - 1}
              step={1}
              value={Math.max(0, TILE_WIDTHS.indexOf(tileWidth as (typeof TILE_WIDTHS)[number]))}
              onChange={(event) => setTileWidth(TILE_WIDTHS[Number(event.target.value)] ?? 220)}
              aria-label="Thumbnail size"
              style={{ width: 60 }}
            />
          </label>
          <button type="button" className={styles.geoButton} onClick={handleAutoCull}>
            Auto-cull
          </button>
          {exportProgress ? (
            <button type="button" className={styles.geoButton} onClick={cancelExport}>
              Cancel export
            </button>
          ) : (
            <button
              type="button"
              className={styles.geoButton}
              disabled={displayedPhotos.length === 0}
              onClick={() => runExport(displayedPhotos.map((p) => p.id))}
            >
              Export…
            </button>
          )}
          {selectedIds.size > 0 && (
            <>
              <button
                type="button"
                className={styles.geoButton}
                disabled={!!exportProgress}
                onClick={() => runExport(Array.from(selectedIds))}
                title={`Export ${selectedIds.size} selected photo(s)`}
              >
                Export {selectedIds.size}
              </button>
              <button
                type="button"
                className={styles.geoButton}
                onClick={() => {
                  const colls = useCollectionsStore.getState().collections;
                  if (colls.length === 0) {
                    window.alert('Create a collection first.');
                    return;
                  }
                  const names = colls.map((c, i) => `${i + 1}. ${c.name}`).join('\n');
                  const input = window.prompt(
                    `Add ${selectedIds.size} photo(s) to collection:\n${names}\n\nEnter number:`,
                  );
                  const idx = Number(input?.trim()) - 1;
                  const col = colls[idx];
                  if (!col) return;
                  for (const id of selectedIds) useCollectionsStore.getState().addPhoto(col.id, id);
                }}
                title="Add selected photos to a collection"
              >
                + Collection
              </button>
              {selectedIds.size === 1 && (
                <button
                  type="button"
                  className={styles.geoButton}
                  onClick={() => {
                    const id = Array.from(selectedIds)[0]!;
                    void createVirtualCopy(id);
                    setSelectedIds(new Set());
                  }}
                  title="Create a virtual copy with independent edits"
                >
                  Virtual Copy
                </button>
              )}
              {selectedIds.size >= 2 && (
                <button
                  type="button"
                  className={styles.geoButton}
                  title="Merge selected exposures into one HDR image"
                  onClick={() => void mergeSelectedPhotos('hdr', Array.from(selectedIds))}
                >
                  Merge HDR
                </button>
              )}
              {selectedIds.size >= 2 && (
                <button
                  type="button"
                  className={styles.geoButton}
                  title="Stitch selected photos side by side into a panorama"
                  onClick={() => void mergeSelectedPhotos('pano', Array.from(selectedIds))}
                >
                  Stitch Pano
                </button>
              )}
            </>
          )}
          {mergeError && (
            <p role="alert" style={{ color: 'var(--c-danger, red)', margin: 0, fontSize: '0.8em' }}>
              {mergeError}
            </p>
          )}
        </div>
      )}

      {/* ── Folder sidebar + grid ── */}
      <div className={styles.libraryBody}>
        <nav className={styles.folderTree} aria-label="Folders">
          <ImportButton onWatchAdded={(f) => setWatchedFolders((prev) => [...prev, f])} />
          <button
            type="button"
            className={`${styles.folderItem} ${activeFolder === null && activeCollectionId === null ? styles.folderItemActive : ''}`}
            onClick={() => {
              setActiveFolder(null);
              setActiveCollection(null);
            }}
          >
            All Photos
          </button>
          {hasUnsorted && (
            <button
              type="button"
              className={`${styles.folderItem} ${activeFolder === '' ? styles.folderItemActive : ''}`}
              style={{ paddingInlineStart: 'calc(var(--s-3) + 12px)' }}
              onClick={() => setActiveFolder('')}
            >
              📄 Unsorted
            </button>
          )}
          {folders.map((folder) => {
            return (
              <button
                key={folder}
                type="button"
                className={`${styles.folderItem} ${activeFolder === folder ? styles.folderItemActive : ''}`}
                style={{ paddingInlineStart: 'calc(var(--s-3) + 12px)' }}
                onClick={() => setActiveFolder(folder)}
                title={folder}
              >
                📂 {folder}
              </button>
            );
          })}
          <div className={styles.folderSectionLabel}>Collections</div>
          <CollectionsPanel />
          {deletedPhotos.length > 0 && (
            <button
              type="button"
              className={styles.folderItem}
              style={{ marginTop: 'auto', opacity: 0.6 }}
              onClick={() => setShowRecentlyDeleted(true)}
            >
              🗑 Recently Deleted ({deletedPhotos.length})
            </button>
          )}
          {watchedFolders.length > 0 && (
            <>
              <p style={{ padding: '4px 8px', opacity: 0.6, fontSize: '0.75em', margin: 0 }}>
                Watched
              </p>
              {watchedFolders.map((wf) => (
                <div
                  key={wf.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '2px 8px',
                    gap: 4,
                    fontSize: '0.8em',
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    📁 {wf.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove watch on ${wf.name}`}
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      opacity: 0.6,
                      fontSize: '1em',
                    }}
                    onClick={() => {
                      void removeWatchedFolder(wf.id);
                      setWatchedFolders((prev) => prev.filter((f) => f.id !== wf.id));
                    }}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </>
          )}
        </nav>
        <div className={styles.gridViewport} ref={viewportRef}>
          {displayedPhotos.length === 0 ? (
            <p className={styles.centerHint}>No photos match the filter.</p>
          ) : (
            <div style={{ paddingTop: grid.topPad, paddingBottom: grid.bottomPad }}>
              <ul
                className={styles.libraryGrid}
                aria-label="Photo grid"
                style={{
                  gridTemplateColumns: `repeat(${grid.columns}, 1fr)`,
                  gridAutoRows: `${rowHeight}px`,
                }}
              >
                {windowed.map((photo, localIndex) => (
                  <li
                    key={photo.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData(PHOTO_DRAG_TYPE, photo.id)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      const dragged = e.dataTransfer.getData(PHOTO_DRAG_TYPE);
                      if (dragged)
                        reorder(
                          dragged,
                          photo.id,
                          displayedPhotos.map((p) => p.id),
                        );
                    }}
                    onContextMenu={(e) =>
                      openContextMenu(e, tileMenu(photo, grid.startIndex + localIndex))
                    }
                    style={
                      selectedIds.has(photo.id)
                        ? {
                            outline: '2px solid var(--c-accent)',
                            borderRadius: 'var(--radius)',
                            outlineOffset: 2,
                          }
                        : undefined
                    }
                  >
                    <LibraryTile
                      photo={photo}
                      onOpen={(e) =>
                        handleTileClick(photo.id, {
                          toggle: e.ctrlKey || e.metaKey,
                          range: e.shiftKey,
                        })
                      }
                      onActivate={() => openPhoto(photo.id)}
                      onLoupe={() => setLoupeIndex(grid.startIndex + localIndex)}
                      onRate={(stars) => setAttributes(photo.id, { rating: stars || undefined })}
                      onFlag={(flag) => setAttributes(photo.id, { flag })}
                    />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {surveyIds && <SurveyView ids={surveyIds} onClose={() => setSurveyIds(null)} />}
      {contextMenu}

      {/* ── Delete confirm dialog ── */}
      {pendingDelete && (
        <div
          className={styles.dialogOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Remove photos from library"
        >
          <div className={styles.dialog}>
            <p className={styles.dialogTitle}>
              Remove {pendingDelete.length} photo{pendingDelete.length === 1 ? '' : 's'} from
              library?
            </p>
            <p className={styles.dialogBody}>
              Files on your device are not touched. You can restore them from Recently Deleted.
            </p>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.geoButton}
                onClick={() => setPendingDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.geoButton}
                style={{ color: 'var(--c-danger)' }}
                onClick={() => {
                  void deletePhotos(pendingDelete);
                  setSelectedIds(new Set());
                  setPendingDelete(null);
                }}
              >
                Remove from library
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Recently Deleted dialog ── */}
      {showRecentlyDeleted && (
        <div
          className={styles.dialogOverlay}
          role="dialog"
          aria-modal="true"
          aria-label="Recently Deleted"
        >
          <div className={styles.dialog} style={{ maxWidth: 480, width: '90vw' }}>
            <p className={styles.dialogTitle}>Recently Deleted ({deletedPhotos.length})</p>
            <ul
              style={{
                listStyle: 'none',
                padding: 0,
                margin: '0 0 var(--s-3)',
                maxHeight: 280,
                overflowY: 'auto',
              }}
            >
              {deletedPhotos.map((p) => (
                <li
                  key={p.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--s-2)',
                    padding: 'var(--s-1) 0',
                    borderBottom: '1px solid var(--c-border)',
                  }}
                >
                  <span
                    style={{
                      flex: 1,
                      fontSize: 'var(--fs-xs)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {p.name}
                  </span>
                  <button
                    type="button"
                    className={styles.snapshotAction}
                    onClick={() => void restorePhotos([p.id])}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className={styles.snapshotAction}
                    style={{ color: 'var(--c-danger)' }}
                    onClick={() => {
                      if (window.confirm(`Permanently delete "${p.name}"?`))
                        void permanentlyDeletePhotos([p.id]);
                    }}
                  >
                    Delete
                  </button>
                </li>
              ))}
            </ul>
            <div className={styles.dialogActions}>
              <button
                type="button"
                className={styles.geoButton}
                onClick={() => setShowRecentlyDeleted(false)}
              >
                Close
              </button>
              {deletedPhotos.length > 0 && (
                <button
                  type="button"
                  className={styles.geoButton}
                  style={{ color: 'var(--c-danger)' }}
                  onClick={() => {
                    if (window.confirm(`Permanently delete all ${deletedPhotos.length} photos?`))
                      void permanentlyDeletePhotos(deletedPhotos.map((p) => p.id));
                  }}
                >
                  Delete All
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {loupeIndex !== null && displayedPhotos[loupeIndex] && (
        <Loupe
          photos={displayedPhotos}
          index={loupeIndex}
          onIndex={setLoupeIndex}
          onClose={() => setLoupeIndex(null)}
          onOpenDevelop={(id) => {
            setLoupeIndex(null);
            openPhoto(id);
          }}
        />
      )}
    </div>
  );
}
