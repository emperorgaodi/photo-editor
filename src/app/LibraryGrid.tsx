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
import { SurveyView } from '@/app/SurveyView';
import { isDirectoryPickerSupported, pickFolderFiles } from '@/library/importFolder';
import {
  addWatchedFolder,
  getWatchedFolders,
  removeWatchedFolder,
  getBlob,
  type WatchedFolder,
} from '@/library/db';
import { mergeHdr } from '@/io/hdrMerge';
import { stitchPanorama } from '@/io/panorama';
import { encodeImage } from '@/io/export';
import { groupDuplicates } from '@/library/imageAnalysis';
import {
  DUPLICATE_MAX_DISTANCE,
  PHOTO_LABELS,
  useLibraryStore,
  visiblePhotos,
  type LibraryPhoto,
  type LibrarySort,
} from '@/store/libraryStore';
import { useBatchExportStore } from '@/store/batchExportStore';
import { CollectionsPanel } from '@/app/CollectionsPanel';
import { useCollectionsStore, smartAlbumMembers } from '@/store/collectionsStore';
import { useThumbnailStore } from '@/store/thumbnailStore';
import { useUiStore } from '@/store/uiStore';

/** Recursively collects every File under a directory handle. */
async function collectDirFiles(dir: FileSystemDirectoryHandle): Promise<File[]> {
  const files: File[] = [];
  for await (const entry of (dir as unknown as { values: () => AsyncIterable<FileSystemHandle> }).values()) {
    if (entry.kind === 'file') {
      files.push(await (entry as FileSystemFileHandle).getFile());
    } else {
      files.push(...await collectDirFiles(entry as FileSystemDirectoryHandle));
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const onInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    setOpen(false);
    if (files.length > 0) void importFiles(files);
  };

  const onFolder = () => {
    setOpen(false);
    void pickFolderFiles().then((files) => {
      if (files && files.length > 0) void importFiles(files);
    });
  };

  const onWatchFolder = () => {
    setOpen(false);
    const picker = (window as unknown as { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
    if (!picker) return;
    void picker().then(async (handle) => {
      const entry = await addWatchedFolder(handle);
      onWatchAdded?.(entry);
      const files = await collectDirFiles(handle);
      if (files.length > 0) void importFiles(files);
    }).catch(() => { /* user cancelled */ });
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
        accept="image/*"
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
          <button type="button" onClick={() => inputRef.current?.click()}>Files</button>
          {isDirectoryPickerSupported() && (
            <button type="button" onClick={onFolder}>Folder</button>
          )}
          {isDirectoryPickerSupported() && (
            <button type="button" onClick={onWatchFolder}>Watch Folder</button>
          )}
        </div>
      )}
    </div>
  );
}

const STARS = [1, 2, 3, 4, 5] as const;

/** A 0–5 star control: clicking a star sets that rating; clicking the current one clears it. */
function StarRating({ rating, onRate }: { rating: number; onRate: (value: number) => void }) {
  return (
    <span className={styles.stars} role="group" aria-label="Rating">
      {STARS.map((star) => (
        <button
          key={star}
          type="button"
          className={styles.star}
          data-on={star <= rating}
          aria-label={`${star} star${star === 1 ? '' : 's'}`}
          aria-pressed={star <= rating}
          onClick={() => onRate(star === rating ? 0 : star)}
        >
          {star <= rating ? '★' : '☆'}
        </button>
      ))}
    </span>
  );
}

/** One grid tile: thumbnail (opens on click) plus name, rating and flag controls. */
function LibraryTile({
  photo,
  onOpen,
  onLoupe,
  onStackClick,
  stackSize,
  stackExpanded,
  onExpandStack,
}: {
  photo: LibraryPhoto;
  onOpen: () => void;
  onLoupe: () => void;
  onStackClick?: () => void;
  stackSize?: number;
  stackExpanded?: boolean;
  onExpandStack?: () => void;
}) {
  const url = useThumbnailStore((state) => state.urls[photo.id]);
  const request = useThumbnailStore((state) => state.request);
  const setAttributes = useLibraryStore((state) => state.setAttributes);

  useEffect(() => {
    request(photo.id);
  }, [photo.id, request]);

  const toggleFlag = (flag: 'pick' | 'reject') =>
    setAttributes(photo.id, { flag: photo.flag === flag ? undefined : flag });

  return (
    <div className={styles.libraryTile}>
      <button
        type="button"
        className={styles.libraryOpen}
        onClick={onOpen}
        aria-label={`Open ${photo.name}`}
        title={`Open ${photo.name}`}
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
        {stackSize && stackSize > 1 ? (
          <span className={styles.stackBadge}>
            <span
              role="button"
              tabIndex={0}
              aria-label={stackExpanded ? 'Collapse stack' : `Expand ${stackSize} similar photos`}
              aria-expanded={stackExpanded}
              title={stackExpanded ? 'Collapse stack' : `Expand ${stackSize} similar photos`}
              onClick={(event) => {
                event.stopPropagation();
                onExpandStack?.();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  event.preventDefault();
                  onExpandStack?.();
                }
              }}
            >
              {stackExpanded ? '▾' : '▸'} {stackSize}
            </span>
            <span
              role="button"
              tabIndex={0}
              aria-label="Compare similar photos"
              title="Compare similar photos"
              onClick={(event) => {
                event.stopPropagation();
                onStackClick?.();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.stopPropagation();
                  event.preventDefault();
                  onStackClick?.();
                }
              }}
            >
              ⧉
            </span>
          </span>
        ) : null}
        {photo.format ? <span className={styles.formatBadge}>{photo.format}</span> : null}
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
      <div className={styles.libraryMeta}>
        <span className={styles.libraryName}>{photo.name}</span>
        <div className={styles.libraryControls}>
          <StarRating
            rating={photo.rating ?? 0}
            onRate={(value) => setAttributes(photo.id, { rating: value || undefined })}
          />
          <span className={styles.flagGroup}>
            <button
              type="button"
              className={styles.flagButton}
              data-on={photo.flag === 'pick'}
              aria-pressed={photo.flag === 'pick'}
              aria-label="Pick"
              title="Pick"
              onClick={() => toggleFlag('pick')}
            >
              ✓
            </button>
            <button
              type="button"
              className={styles.flagButton}
              data-on={photo.flag === 'reject'}
              aria-pressed={photo.flag === 'reject'}
              aria-label="Reject"
              title="Reject"
              onClick={() => toggleFlag('reject')}
            >
              ✕
            </button>
          </span>
        </div>
        <span className={styles.labelGroup} role="group" aria-label="Colour label">
          {PHOTO_LABELS.map((label) => (
            <button
              key={label.name}
              type="button"
              className={styles.labelSwatch}
              data-on={photo.label === label.name}
              style={{ background: label.color }}
              aria-label={label.name}
              aria-pressed={photo.label === label.name}
              title={label.name}
              onClick={() =>
                setAttributes(photo.id, {
                  label: photo.label === label.name ? undefined : label.name,
                })
              }
            />
          ))}
        </span>
      </div>
    </div>
  );
}

/** Tile widths the size slider offers (px column stride). */
const TILE_WIDTHS = [140, 180, 220, 280, 340] as const;
/** Fixed height reserved for a tile's name/rating/flag/label meta, px. */
const META_HEIGHT = 100;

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

  // #139: rescan watched folders whenever the tab regains focus
  useEffect(() => {
    const importFiles = useLibraryStore.getState().importFiles;
    const scan = async () => {
      const folders = await getWatchedFolders();
      for (const f of folders) {
        try {
          const perm = await (f.handle as unknown as { requestPermission: (d: object) => Promise<string> })
            .requestPermission({ mode: 'read' });
          if (perm !== 'granted') continue;
          const files = await collectDirFiles(f.handle);
          if (files.length > 0) await importFiles(files);
        } catch { /* handle no longer accessible */ }
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') void scan(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const openPhoto = (id: string) => {
    void openStoredPhoto((file) => loader.open(file), id).then(() => setModule('develop'));
  };

  const [mergeError, setMergeError] = useState<string | null>(null);
  const [watchedFolders, setWatchedFolders] = useState<WatchedFolder[]>([]);
  useEffect(() => { void getWatchedFolders().then(setWatchedFolders); }, []);

  /** Decodes blobs for the given ids, runs the merge, imports the result. */
  const mergeSelectedPhotos = async (mode: 'hdr' | 'pano', ids: string[]) => {
    setMergeError(null);
    try {
      const images = await Promise.all(ids.map(async (id) => {
        const blob = await getBlob(id);
        if (!blob) throw new Error(`Blob not found for ${id}`);
        const bitmap = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        return canvas.getContext('2d')!.getImageData(0, 0, bitmap.width, bitmap.height);
      }));
      const merged = mode === 'hdr' ? mergeHdr(images) : stitchPanorama(images);
      const outBlob = await encodeImage(merged, { format: 'jpeg', quality: 0.95, colorSpace: 'srgb' });
      const label = mode === 'hdr' ? 'HDR Merge' : 'Panorama';
      const file = new File([outBlob], `${label} ${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);
  const [showRecentlyDeleted, setShowRecentlyDeleted] = useState(false);
  const [spray, setSpray] = useState<string>('off');
  const [surveyIds, setSurveyIds] = useState<readonly string[] | null>(null);
  const [expandedStacks, setExpandedStacks] = useState<Set<string>>(new Set());
  const [tileWidth, setTileWidth] = useState<number>(220);
  const [isBarExpanded, setIsBarExpanded] = useState(false);
  const [searchText, setSearchText] = useState('');
  const setAttributes = useLibraryStore((state) => state.setAttributes);

  const handleTileClick = (id: string) => {
    if (spray === 'off') {
      openPhoto(id);
    } else if (spray === 'pick' || spray === 'reject') {
      setAttributes(id, { flag: spray });
    } else {
      setAttributes(id, { rating: Number(spray) || undefined });
    }
  };

  const activeCollectionId = useCollectionsStore((state) => state.activeCollectionId);
  const activeCollection = useCollectionsStore((state) =>
    state.collections.find((c) => c.id === state.activeCollectionId),
  );
  const setActiveCollection = useCollectionsStore((state) => state.setActive);

  const allShown = visiblePhotos(photos, filter, sort);
  const collectionFiltered = activeCollectionId && activeCollection
    ? (() => {
        const ids = new Set(
          activeCollection.criteria
            ? smartAlbumMembers(photos, activeCollection.criteria)
            : activeCollection.photoIds
        );
        return allShown.filter((p) => ids.has(p.id));
      })()
    : allShown;
  const shown = searchText ? collectionFiltered.filter((p) => {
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
        if (field === 'format') return (p.format ?? '').toLowerCase() === (val ?? '').toLowerCase();
        if (field === 'date' && val) return p.name.includes(val);
      }
      return p.name.toLowerCase().includes(term.toLowerCase());
    });
  }) : collectionFiltered;

  // Derive unique folder prefixes from any photo names that include a '/'.
  const folders = useMemo(() => {
    const seen = new Set<string>();
    for (const p of photos) {
      const slash = p.name.lastIndexOf('/');
      if (slash > 0) seen.add(p.name.slice(0, slash));
    }
    return Array.from(seen).sort();
  }, [photos]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const folderFiltered = useMemo(() => {
    if (activeFolder === null) return shown;
    if (activeFolder === '') return shown.filter((p) => !p.name.includes('/'));
    return shown.filter((p) => p.name.startsWith(activeFolder + '/') || p.name === activeFolder);
  }, [shown, activeFolder]);

  // Stack near-duplicates: badge the lead tile with count; non-leads hidden when collapsed.
  const stacks = useMemo(() => {
    const groups = groupDuplicates(folderFiltered, DUPLICATE_MAX_DISTANCE);
    const order = new Map(folderFiltered.map((p, i) => [p.id, i]));
    const byLead = new Map<string, string[]>();
    for (const group of groups) {
      const lead = group.reduce((a, b) => ((order.get(a) ?? 0) <= (order.get(b) ?? 0) ? a : b));
      byLead.set(lead, group);
    }
    return byLead;
  }, [folderFiltered]);

  // Photos to actually display: collapse stacks by hiding non-lead members.
  const displayedPhotos = useMemo(() => {
    if (stacks.size === 0) return folderFiltered;
    const hidden = new Set<string>();
    for (const [lead, members] of stacks) {
      if (!expandedStacks.has(lead)) {
        for (const id of members) {
          if (id !== lead) hidden.add(id);
        }
      }
    }
    return hidden.size === 0 ? folderFiltered : folderFiltered.filter((p) => !hidden.has(p.id));
  }, [folderFiltered, stacks, expandedStacks]);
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
  }, [loupeIndex, surveyIds, displayedPhotos.length, loupeStart, selectedIds, setSurveyIds]);

  const hasUnsorted = photos.some((p) => !p.name.includes('/'));

  if (photos.length === 0 && !progress) {
    return (
      <div className={styles.libraryPane}>
        <div className={styles.libraryFilterBar}>
          <span className={styles.filterSep} />
        </div>
        <div className={styles.libraryBody}>
          <nav className={styles.folderTree} aria-label="Folders">
            <ImportButton />
            <button
              type="button"
              className={`${styles.folderItem} ${styles.folderItemActive}`}
            >
              All Photos
            </button>
            <div className={styles.folderSectionLabel}>Collections</div>
            <CollectionsPanel />
          </nav>
          <div className={styles.gridViewport}>
            <p className={styles.centerHint}>No photos yet — import some to get started.</p>
            {showRecentlyDeleted && (
              <div className={styles.dialogOverlay} role="dialog" aria-modal="true" aria-label="Recently Deleted">
                <div className={styles.dialog} style={{ maxWidth: 480, width: '90vw' }}>
                  <p className={styles.dialogTitle}>Recently Deleted ({deletedPhotos.length})</p>
                  <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 var(--s-3)', maxHeight: 280, overflowY: 'auto' }}>
                    {deletedPhotos.map((p) => (
                      <li key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', padding: 'var(--s-1) 0', borderBottom: '1px solid var(--c-border)' }}>
                        <span style={{ flex: 1, fontSize: 'var(--fs-xs)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                        <button type="button" className={styles.snapshotAction} onClick={() => void restorePhotos([p.id])}>Restore</button>
                        <button type="button" className={styles.snapshotAction} style={{ color: 'var(--c-danger)' }} onClick={() => { if (window.confirm(`Permanently delete "${p.name}"?`)) void permanentlyDeletePhotos([p.id]); }}>Delete</button>
                      </li>
                    ))}
                  </ul>
                  <div className={styles.dialogActions}>
                    <button type="button" className={styles.geoButton} onClick={() => setShowRecentlyDeleted(false)}>Close</button>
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
      {/* ── Filter bar ── */}
      <div className={styles.libraryFilterBar}>
        <span className={styles.filterSep} />
        <input
          type="search"
          className={styles.filterSearch}
          placeholder="Search…"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          aria-label="Search photos"
        />
        <span className={styles.filterSep} />
        {/* Flag buttons */}
        <button type="button" className={`${styles.filterChip} ${filter.flag === 'pick' ? styles.filterChipOn : ''}`}
          onClick={() => setFilter({ flag: filter.flag === 'pick' ? 'all' : 'pick' })} title="Picks only">✓</button>
        <button type="button" className={`${styles.filterChip} ${filter.flag === 'reject' ? styles.filterChipOn : ''}`}
          onClick={() => setFilter({ flag: filter.flag === 'reject' ? 'all' : 'reject' })} title="Rejects only">✕</button>
        <span className={styles.filterSep} />
        {/* Rating buttons */}
        {[1,2,3,4,5].map((r) => (
          <button key={r} type="button"
            className={`${styles.filterChip} ${filter.minRating === r ? styles.filterChipOn : ''}`}
            onClick={() => setFilter({ minRating: filter.minRating === r ? 0 : r })}
            title={`${r}★ and above`}
          >{'★'.repeat(r)}</button>
        ))}
        <span className={styles.filterSep} />
        {/* Color labels */}
        {PHOTO_LABELS.map((label) => (
          <button key={label.name} type="button"
            className={`${styles.filterDot} ${filter.label === label.name ? styles.filterDotOn : ''}`}
            style={{ '--dot-color': label.color } as React.CSSProperties}
            onClick={() => setFilter({ label: filter.label === label.name ? 'all' : label.name })}
            title={label.name}
          />
        ))}
        <span style={{ flex: 1 }} />
        <span className={styles.barControl} style={{ opacity: 0.6, fontSize: 'var(--fs-xs)' }}>
          {displayedPhotos.length}{progress ? ` (${progress.done}/${progress.total})` : ''}
        </span>
        <button
          type="button"
          className={styles.geoButton}
          onClick={() => setIsBarExpanded((v) => !v)}
          aria-expanded={isBarExpanded}
          title={isBarExpanded ? 'Collapse options' : 'More options'}
        >
          {isBarExpanded ? '▴' : '⋯'}
        </button>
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
                <option key={label.name} value={label.name}>{label.name}</option>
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
                const input = window.prompt(`Add ${selectedIds.size} photo(s) to collection:\n${names}\n\nEnter number:`);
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
            onClick={() => { setActiveFolder(null); setActiveCollection(null); }}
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
            const depth = (folder.match(/\//g) ?? []).length;
            const label = folder.split('/').pop() ?? folder;
            return (
              <button
                key={folder}
                type="button"
                className={`${styles.folderItem} ${activeFolder === folder ? styles.folderItemActive : ''}`}
                style={{ paddingInlineStart: `calc(var(--s-3) + ${depth * 12}px)` }}
                onClick={() => setActiveFolder(folder)}
                title={folder}
              >
                📂 {label}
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
              <p style={{ padding: '4px 8px', opacity: 0.6, fontSize: '0.75em', margin: 0 }}>Watched</p>
              {watchedFolders.map((wf) => (
                <div key={wf.id} style={{ display: 'flex', alignItems: 'center', padding: '2px 8px', gap: 4, fontSize: '0.8em' }}>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>📁 {wf.name}</span>
                  <button
                    type="button"
                    aria-label={`Remove watch on ${wf.name}`}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', opacity: 0.6, fontSize: '1em' }}
                    onClick={() => {
                      void removeWatchedFolder(wf.id);
                      setWatchedFolders((prev) => prev.filter((f) => f.id !== wf.id));
                    }}
                  >✕</button>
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
                  style={selectedIds.has(photo.id) ? { outline: '2px solid var(--c-accent)', borderRadius: 'var(--radius)', outlineOffset: 2 } : undefined}
                  onClick={(e) => {
                    if (e.ctrlKey || e.metaKey) {
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(photo.id)) next.delete(photo.id); else next.add(photo.id);
                        return next;
                      });
                      e.stopPropagation();
                    }
                  }}
                >
                  <LibraryTile
                    photo={photo}
                    onOpen={() => handleTileClick(photo.id)}
                    onLoupe={() => setLoupeIndex(grid.startIndex + localIndex)}
                    onStackClick={() => setSurveyIds(stacks.get(photo.id) ?? null)}
                    stackSize={stacks.get(photo.id)?.length}
                    stackExpanded={expandedStacks.has(photo.id)}
                    onExpandStack={() => {
                      setExpandedStacks((prev) => {
                        const next = new Set(prev);
                        if (next.has(photo.id)) next.delete(photo.id);
                        else next.add(photo.id);
                        return next;
                      });
                    }}
                  />
                </li>
              ))}
            </ul>
          </div>
        )}
        </div>
      </div>

      {surveyIds && <SurveyView ids={surveyIds} onClose={() => setSurveyIds(null)} />}

      {/* ── Delete confirm dialog ── */}
      {pendingDelete && (
        <div className={styles.dialogOverlay} role="dialog" aria-modal="true" aria-label="Delete photos">
          <div className={styles.dialog}>
            <p className={styles.dialogTitle}>
              Move {pendingDelete.length} photo{pendingDelete.length === 1 ? '' : 's'} to Recently Deleted?
            </p>
            <p className={styles.dialogBody}>
              You can restore them from Recently Deleted later.
            </p>
            <div className={styles.dialogActions}>
              <button type="button" className={styles.geoButton} onClick={() => setPendingDelete(null)}>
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
                Move to Recently Deleted
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Recently Deleted dialog ── */}
      {showRecentlyDeleted && (
        <div className={styles.dialogOverlay} role="dialog" aria-modal="true" aria-label="Recently Deleted">
          <div className={styles.dialog} style={{ maxWidth: 480, width: '90vw' }}>
            <p className={styles.dialogTitle}>Recently Deleted ({deletedPhotos.length})</p>
            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 var(--s-3)', maxHeight: 280, overflowY: 'auto' }}>
              {deletedPhotos.map((p) => (
                <li key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 'var(--s-2)', padding: 'var(--s-1) 0', borderBottom: '1px solid var(--c-border)' }}>
                  <span style={{ flex: 1, fontSize: 'var(--fs-xs)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                  <button type="button" className={styles.snapshotAction} onClick={() => void restorePhotos([p.id])}>Restore</button>
                  <button type="button" className={styles.snapshotAction} style={{ color: 'var(--c-danger)' }} onClick={() => { if (window.confirm(`Permanently delete "${p.name}"?`)) void permanentlyDeletePhotos([p.id]); }}>Delete</button>
                </li>
              ))}
            </ul>
            <div className={styles.dialogActions}>
              <button type="button" className={styles.geoButton} onClick={() => setShowRecentlyDeleted(false)}>Close</button>
              {deletedPhotos.length > 0 && (
                <button type="button" className={styles.geoButton} style={{ color: 'var(--c-danger)' }}
                  onClick={() => { if (window.confirm(`Permanently delete all ${deletedPhotos.length} photos?`)) void permanentlyDeletePhotos(deletedPhotos.map((p) => p.id)); }}>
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
