/**
 * The application frame: top bar, side panels, canvas area and filmstrip.
 *
 * Owns layout only. Module content is rendered by the Library and Develop
 * features; this file must not accumulate editing logic.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from '@/app/AppShell.module.css';
import {
  AiPanel,
  BasicPanel,
  DcpProfilePicker,
  HslColorPanel,
  TreatmentToggle,
} from '@/app/BasicPanel';
import { BubbleSection } from '@/ui/BubbleSection';
import { SnapshotsPanel } from '@/app/SnapshotsPanel';
import { CropPanel } from '@/app/CropPanel';
import { CropTool } from '@/app/CropTool';
import { MaskOverlay } from '@/app/MaskOverlay';
import { SpotOverlay } from '@/app/SpotOverlay';
import { LibraryGrid } from '@/app/LibraryGrid';
import { loadAnalysisMaps } from '@/app/analysis';
import { MasksPanel } from '@/app/MasksPanel';
import { MetadataPanel } from '@/app/MetadataPanel';
import { RetouchPanel } from '@/app/RetouchPanel';
import { RedEyePanel } from '@/app/RedEyePanel';
import { FillPanel } from '@/app/FillPanel';
import { RemoveOverlay } from '@/app/RemoveOverlay';
import { RemovePanel } from '@/app/RemovePanel';
import { rasterizeDabs } from '@/app/removeMask';
import { RemoveAreaTooLargeError, fillRegion, removeObject } from '@/app/contentAwareFill';
import { makePatch } from '@/edits/patch';
import { useJobStore } from '@/store/jobStore';
import { CurveEditor } from '@/app/CurveEditor';
import { ExportDialog, loadExportPrefs, renderExport } from '@/app/ExportDialog';
import { PrintView } from '@/app/PrintView';
import { Filmstrip } from '@/app/Filmstrip';
import { GeometryControls } from '@/app/GeometryControls';
import { HistoryPanel } from '@/app/HistoryPanel';
import { ModuleSwitch } from '@/app/ModuleSwitch';
import {
  getCurrentPhotoId,
  restoreLastPhoto,
  startEditAutosave,
  pasteSettingsToSelection,
} from '@/app/editPersistence';
import { PhotoLoader } from '@/app/photoLoader';
import { PresetsPanel } from '@/app/PresetsPanel';
import { PhotoOpener } from '@/app/PhotoOpener';
import { isModKey } from '@/app/platform';
import { isEditableTarget } from '@/app/viewInput';
import { ResizeHandle } from '@/app/ResizeHandle';
import { VersionsPopover } from '@/app/VersionsPopover';
import { JobsPill } from '@/app/JobsPill';
import { SyncPanel } from '@/app/SyncPanel';
import { Viewport } from '@/app/Viewport';
import { Histogram } from '@/ui/Histogram';
import { outputSize, sampleSourceUv } from '@/edits/geometry';
import type { Renderer } from '@/engine/renderer';
import type { Size } from '@/engine/view';
import { COMPACT_BREAKPOINT_PX, useUiStore } from '@/store/uiStore';
import { useEditStore } from '@/store/editStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useToolStore } from '@/store/toolStore';
import { useVersionStore } from '@/store/versionStore';
import { useViewStore } from '@/store/viewStore';
import { createDecoder } from '@/io/decoder';
import { DEFAULT_EXPORT_OPTIONS, downloadBlob, exportFileName } from '@/io/export';
import { usePhotoStore } from '@/store/photoStore';
import { useLibraryStore } from '@/store/libraryStore';
import { openStoredPhoto } from '@/app/editPersistence';
import { getBlob } from '@/library/db';
import { useMediaQuery } from '@/ui/useMediaQuery';
import { CheatSheet } from '@/app/CheatSheet';
import { CommandPalette } from '@/app/CommandPalette';
import { CullView } from '@/app/CullView';
import { TutorialOverlay, useTutorial } from '@/app/TutorialOverlay';
import { MenuBar } from '@/app/MenuBar';
import { ColorWheels } from '@/app/ColorWheels';
import colorWheelStyles from '@/app/ColorWheels.module.css';

/** Small Export dropdown: quick re-export or open the full dialog. */
function ExportDropdown({
  hasImage,
  onOpenDialog,
  onExportPrevious,
  onOpenPrint,
  hasPreviousPrefs,
}: {
  hasImage: boolean;
  onOpenDialog: () => void;
  onExportPrevious: () => void;
  onOpenPrint: () => void;
  hasPreviousPrefs: boolean;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);
  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className={styles.textButton}
        disabled={!hasImage}
        onClick={() => setOpen((v) => !v)}
      >
        Export ▾
      </button>
      {open && (
        <div className={styles.exportDropdownMenu}>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenDialog();
            }}
          >
            Export…
          </button>
          <button
            type="button"
            disabled={!hasPreviousPrefs}
            onClick={() => {
              setOpen(false);
              onExportPrevious();
            }}
            title="Export with previous settings (⌘⇧E)"
          >
            Export with previous
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenPrint();
            }}
            title="Print (⌘P)"
          >
            Print…
          </button>
        </div>
      )}
    </div>
  );
}

/** Upright preset buttons: zero out vertical/horizontal perspective corrections. */
function UprightPresets() {
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const apply = (label: string, v: number, h: number) => {
    setParam('perspV', v);
    setParam('perspH', h);
    commit(label);
  };
  return (
    <div className={styles.uprightRow}>
      <span className={styles.panelLabel}>Upright</span>
      <button
        type="button"
        className={styles.uprightBtn}
        onClick={() => apply('Upright: Level', 0, 0)}
        title="Zero vertical + horizontal distortion"
      >
        Level
      </button>
      <button
        type="button"
        className={styles.uprightBtn}
        onClick={() => apply('Upright: Vertical', 0, useEditStore.getState().params.perspH)}
        title="Zero vertical only"
      >
        Vertical
      </button>
      <button
        type="button"
        className={styles.uprightBtn}
        onClick={() => apply('Upright: Full', 0, 0)}
        title="Zero all perspective"
      >
        Full
      </button>
    </div>
  );
}

export function AppShell() {
  const module = useUiStore((state) => state.module);
  const isLeftPanelOpen = useUiStore((state) => state.isLeftPanelOpen);
  const isRightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const isFilmstripOpen = useUiStore((state) => state.isFilmstripOpen);
  const leftPanelWidth = useUiStore((state) => state.leftPanelWidth);
  const rightPanelWidth = useUiStore((state) => state.rightPanelWidth);
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const toggleLeftPanel = useUiStore((state) => state.toggleLeftPanel);
  const toggleRightPanel = useUiStore((state) => state.toggleRightPanel);
  const softProofing = useUiStore((state) => state.softProofing);
  const toggleSoftProofing = useUiStore((state) => state.toggleSoftProofing);
  // The source (uploaded) size; the displayed size is this run through geometry.
  const sourceSizeRef = useRef<Size | null>(null);
  const geometry = useEditStore((state) => state.geometry);
  const [photoLoader] = useState(
    () =>
      new PhotoLoader({
        createDecoder,
        onImageSize: (size) => {
          sourceSizeRef.current = size;
          useViewStore.getState().setImageSize(outputSize(size, useEditStore.getState().geometry));
        },
        onReloadError: (error) =>
          usePhotoStore
            .getState()
            .failLoading(
              error instanceof Error ? error.message : 'The photo could not be shown again.',
            ),
      }),
  );
  // The loader recreates its decoder on demand, so StrictMode's mount/unmount/mount is safe.
  useEffect(() => () => photoLoader.dispose(), [photoLoader]);

  // Autosave edits per photo and restore the last-edited photo after a reload (idx20).
  const hasRestoredRef = useRef(false);
  useEffect(() => {
    const stopAutosave = startEditAutosave();
    if (!hasRestoredRef.current) {
      hasRestoredRef.current = true;
      void restoreLastPhoto((file) => photoLoader.open(file))
        .then((name) => {
          if (name) usePhotoStore.getState().finishLoading(name);
        })
        .catch(() => {
          // A restore failure is non-fatal: the user can still open a photo.
        });
    }
    return stopAutosave;
  }, [photoLoader]);

  // Re-bake content-aware-fill patches onto the source whenever they change
  // (undo/redo, restore, load) so the canvas + export reflect the current fills.
  useEffect(() => {
    void photoLoader.setPatches(useEditStore.getState().patches);
    return useEditStore.subscribe((state, previous) => {
      if (state.patches !== previous.patches) void photoLoader.setPatches(state.patches);
    });
  }, [photoLoader]);

  // Prefetch prev+next photo blobs after the current one opens (background, best-effort).
  const currentPhotoName = usePhotoStore((state) => state.fileName);
  useEffect(() => {
    if (!currentPhotoName) return;
    const { photos } = useLibraryStore.getState();
    const idx = photos.findIndex((p) => p.id === getCurrentPhotoId());
    if (idx < 0) return;
    const prev = photos[idx - 1];
    const next = photos[idx + 1];
    if (next) void getBlob(next.id);
    if (prev) void getBlob(prev.id);
  }, [currentPhotoName]);

  // Re-decode when the demosaic quality changes (only meaningful for RAW files; no-op otherwise).
  const demosaicQual = useEditStore((state) => state.params.demosaicQual);
  const prevDemosaicQualRef = useRef(demosaicQual);
  useEffect(() => {
    if (prevDemosaicQualRef.current === demosaicQual) return;
    prevDemosaicQualRef.current = demosaicQual;
    void photoLoader.reopen(demosaicQual);
  }, [demosaicQual, photoLoader]);

  // Crop/rotate change the displayed size, so re-fit the view to the new output.
  useEffect(() => {
    const source = sourceSizeRef.current;
    if (source) useViewStore.getState().setImageSize(outputSize(source, geometry));
  }, [geometry]);

  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);

  const exportWithPrevious = useCallback(async (): Promise<void> => {
    if (!renderer || !useViewStore.getState().image) return;
    const prefs = loadExportPrefs() ?? {
      ...DEFAULT_EXPORT_OPTIONS,
      colorSpace: 'srgb',
      longEdge: null,
    };
    const { fileName: name, failLoading } = usePhotoStore.getState();
    try {
      const blob = await renderExport(renderer, prefs);
      const template = prefs.filenameTemplate || undefined;
      downloadBlob(blob, exportFileName(name ?? 'photo', prefs.format, template));
    } catch (error) {
      failLoading(error instanceof Error ? error.message : 'The photo could not be exported.');
    }
  }, [renderer]);
  const [isCheatSheetOpen, setIsCheatSheetOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [hslView, setHslView] = useState<'hsl' | 'color'>('hsl');
  const [hslSubTab, setHslSubTab] = useState<'hue' | 'sat' | 'lum' | 'all'>('all');
  const bwAmount = useEditStore((state) => state.params.bwAmount);
  const tutorial = useTutorial(module);
  const isCropping = useToolStore((state) => state.isCropping);
  const isRetouching = useToolStore((state) => state.isRetouching);
  const isRemoving = useToolStore((state) => state.isRemoving);
  const isBrushingMask = useToolStore((state) => state.isBrushingMask);
  const isTAT = useToolStore((state) => state.isTAT);
  const tatMode = useToolStore((state) => state.tatMode);
  const maskSelectedId = useMaskUiStore((state) => state.selectedId);
  const isMaskOverlayShown = useMaskUiStore((state) => state.isOverlayShown);
  const hasImage = useViewStore((state) => state.image !== null);
  const fileName = usePhotoStore((state) => state.fileName);

  // The loader still owns the renderer for re-uploads; export also needs it to read pixels.
  const handleRendererChange = useCallback(
    (next: Renderer | null) => {
      photoLoader.attachRenderer(next);
      setRenderer(next);
      // A restored GPU context comes back empty, so its analysis maps must be re-sent.
      if (next) void loadAnalysisMaps(next);
    },
    [photoLoader],
  );

  // Subject/sky/depth maps belong to the photo: swap them whenever a different photo opens.
  // Keyed by id, because a virtual copy has the same file name as its original.
  const photoId = useVersionStore((state) => state.photoId);
  useEffect(() => {
    if (renderer && photoId) void loadAnalysisMaps(renderer);
  }, [renderer, photoId]);

  // Content-aware fill: read the current source, remove the clicked disc in the
  // PatchMatch worker, and store the result as a raster patch (one undo step).
  const handleFillAt = useCallback(
    (nx: number, ny: number) => {
      const jobs = useJobStore.getState();
      const jobId = jobs.start({ kind: 'fill', label: 'Content-aware fill' });
      const { geometry } = useEditStore.getState();
      const filledId = getCurrentPhotoId();
      void (async () => {
        try {
          const source = await photoLoader.getSourcePixels();
          if (!source) {
            jobs.finish(jobId, 'error', 'No photo to fill.');
            return;
          }
          // The click and radius are relative to the photo as shown: cropped and rotated.
          const at = sampleSourceUv(geometry, { x: nx, y: ny });
          const shown = outputSize(source, geometry);
          const radiusPx = useToolStore.getState().fillRadius * Math.min(shown.width, shown.height);
          const fill = await fillRegion(
            source,
            at.x * source.width,
            at.y * source.height,
            radiusPx,
          );
          // Another photo may be open by now, and it must not get this fill.
          if (fill && getCurrentPhotoId() === filledId)
            useEditStore.getState().addPatch(makePatch(fill.blob, fill.rect));
          jobs.finish(jobId, 'done');
        } catch (error) {
          jobs.finish(jobId, 'error', error instanceof Error ? error.message : 'Fill failed.');
        }
      })();
    },
    [photoLoader],
  );

  // Remove: turn the painted strokes into a mask, let the model (or PatchMatch) paint over it,
  // and store the cropped result as a raster patch (one undo step).
  const handleRemove = useCallback(() => {
    const strokes = useToolStore.getState().removeDabs;
    if (strokes.length === 0) return;
    const jobs = useJobStore.getState();
    const jobId = jobs.start({ kind: 'fill', label: 'Removing…' });
    const { geometry } = useEditStore.getState();
    const editedId = getCurrentPhotoId();
    void (async () => {
      try {
        const source = await photoLoader.getSourcePixels();
        if (!source) {
          jobs.finish(jobId, 'error', 'No photo to remove from.');
          return;
        }
        // Strokes are relative to the photo as shown: cropped and rotated.
        const shown = outputSize(source, geometry);
        const radiusScale =
          Math.min(shown.width, shown.height) / Math.min(source.width, source.height);
        const sourceStrokes = strokes.map((dab) => ({
          ...dab,
          ...sampleSourceUv(geometry, dab),
          radius: dab.radius * radiusScale,
        }));
        const mask = rasterizeDabs(sourceStrokes, source.width, source.height);
        const removed = await removeObject(source, mask);
        if (getCurrentPhotoId() !== editedId) {
          jobs.finish(jobId, 'cancelled'); // Another photo is open now; it must not get this.
          return;
        }
        if (removed) {
          useEditStore.getState().addPatch(makePatch(removed.blob, removed.rect), 'Remove');
        }
        useToolStore.getState().clearRemoveDabs();
        jobs.finish(jobId, 'done');
      } catch (error) {
        const message =
          error instanceof RemoveAreaTooLargeError
            ? 'That area is too large to remove in one go. Try a smaller part.'
            : error instanceof Error
              ? error.message
              : 'Remove failed.';
        jobs.finish(jobId, 'error', message);
      }
    })();
  }, [photoLoader]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (isModKey(event) && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) useEditStore.getState().redo();
        else useEditStore.getState().undo();
        return;
      }
      if (isModKey(event) && key === 'y') {
        event.preventDefault(); // Windows redo alias.
        useEditStore.getState().redo();
        return;
      }
      if (isModKey(event) && event.shiftKey && key === 's') {
        event.preventDefault(); // Otherwise the browser's Save-page dialog opens.
        // Keep this prompt copy in sync with handleSave in VersionsPopover.
        if (useViewStore.getState().image !== null) {
          const name = window.prompt('Name this version');
          const trimmed = name?.trim();
          if (trimmed) useVersionStore.getState().create(trimmed);
        }
        return;
      }
      if (isModKey(event) && event.shiftKey && key === 'c') {
        event.preventDefault();
        if (useViewStore.getState().image !== null) useEditStore.getState().copySettings();
        return;
      }
      if (isModKey(event) && event.shiftKey && key === 'v') {
        event.preventDefault();
        if (useViewStore.getState().image !== null) void pasteSettingsToSelection();
        return;
      }
      if (isModKey(event) && event.shiftKey && key === 'e') {
        event.preventDefault();
        void exportWithPrevious();
        return;
      }
      if (isModKey(event) && key === 'e') {
        event.preventDefault(); // Otherwise Ctrl/⌘+E can trigger a browser action.
        if (useViewStore.getState().image !== null) setIsExportOpen(true);
        return;
      }
      if (isModKey(event) && key === 'p') {
        event.preventDefault(); // Otherwise the browser prints the app UI.
        if (useViewStore.getState().image !== null) useUiStore.getState().setModule('print');
        return;
      }
      if (isModKey(event) && key === 'k') {
        event.preventDefault();
        setIsCommandPaletteOpen((v) => !v);
        return;
      }
      if (isModKey(event) || event.altKey || isEditableTarget(event.target)) return;
      // Bare keys below; ignore while typing.
      if (key === '?') {
        setIsCheatSheetOpen((v) => !v);
        return;
      }
      // Bare keys, so ignore them while typing.
      if (key === 's' && useUiStore.getState().module === 'develop') {
        if (useViewStore.getState().image !== null) toggleSoftProofing();
      } else if (key === 'j') {
        if (useViewStore.getState().image !== null) useViewStore.getState().toggleClipping();
      } else if (key === '\\') {
        if (useViewStore.getState().image !== null) useViewStore.getState().setShowingBefore(true);
        return;
      } else if (key === 'y') {
        if (useViewStore.getState().image !== null) useViewStore.getState().toggleSplit();
      } else if (key === 'r') {
        // Crop only an upright image for now; rotate/flip compose but the overlay maps 1:1.
        const geo = useEditStore.getState().geometry;
        const canCrop = geo.rotate90 === 0 && !geo.flipH && !geo.flipV;
        if (useViewStore.getState().image !== null && canCrop) useToolStore.getState().startCrop();
      } else if (key === 'o') {
        // Toggle the selected mask's on-canvas overlay.
        if (useMaskUiStore.getState().selectedId !== null)
          useMaskUiStore.getState().toggleOverlay();
      } else if (key === 'h') {
        // Toggle retouch mode (place heal/clone spots on the canvas).
        if (useViewStore.getState().image !== null) {
          const tool = useToolStore.getState();
          if (tool.isRetouching) tool.stopRetouch();
          else tool.startRetouch();
        }
      }
    };
    function handleKeyUp(event: KeyboardEvent) {
      if (event.key === '\\') useViewStore.getState().setShowingBefore(false);
    }
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [exportWithPrevious, toggleSoftProofing]);

  // Custom event listeners wired by MenuBar (avoids prop drilling).
  useEffect(() => {
    const handlers: Record<string, () => void> = {
      'lumina:cheatSheet': () => setIsCheatSheetOpen((v) => !v),
      'lumina:tutorial': () => tutorial.show(),
      'lumina:commandPalette': () => setIsCommandPaletteOpen((v) => !v),
      'lumina:exportDialog': () => {
        if (hasImage) setIsExportOpen(true);
      },
      'lumina:exportPrevious': () => {
        void exportWithPrevious();
      },
      'lumina:import': () => {
        document.querySelector<HTMLInputElement>('input[type="file"][accept]')?.click();
      },
    };
    const toolHandler = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      const tool = useToolStore.getState();
      if (detail === 'crop') {
        if (hasImage) tool.startCrop();
      } else if (detail === 'redEye') {
        if (hasImage) {
          if (tool.isRedEyeing) tool.stopRedEye();
          else tool.startRedEye();
        }
      } else if (detail === 'brush') {
        if (hasImage) {
          if (tool.isBrushingMask) tool.stopBrushMask();
          else tool.startBrushMask();
        }
      } else if (detail === 'fill') {
        if (hasImage) {
          if (tool.isFilling) tool.stopFill();
          else tool.startFill();
        }
      } else if (detail === 'wb') {
        if (hasImage) {
          if (tool.isPickingWhiteBalance) tool.stopWhiteBalancePick();
          else tool.startWhiteBalancePick();
        }
      }
    };
    const navigateHandler = (e: Event) => {
      const delta = (e as CustomEvent<number>).detail;
      const { photos } = useLibraryStore.getState();
      const idx = photos.findIndex((p) => p.id === getCurrentPhotoId());
      if (idx < 0) return;
      const next = photos[idx + delta];
      if (!next) return;
      void openStoredPhoto((file) => photoLoader.open(file), next.id).then(() =>
        useUiStore.getState().setModule('develop'),
      );
    };
    const flagHandler = (e: Event) => {
      const flag = (e as CustomEvent<'pick' | 'reject'>).detail;
      const { photos, setAttributes } = useLibraryStore.getState();
      const photo = photos.find((p) => p.id === getCurrentPhotoId());
      if (!photo) return;
      setAttributes(photo.id, { flag: photo.flag === flag ? undefined : flag });
    };
    const ratingHandler = (e: Event) => {
      const value = (e as CustomEvent<number>).detail;
      const { photos, setAttributes } = useLibraryStore.getState();
      const photo = photos.find((p) => p.id === getCurrentPhotoId());
      if (!photo) return;
      setAttributes(photo.id, { rating: (photo.rating === value ? 0 : value) || undefined });
    };
    const entries = Object.entries(handlers);
    entries.forEach(([ev, fn]) => document.addEventListener(ev, fn));
    document.addEventListener('lumina:tool', toolHandler);
    document.addEventListener('lumina:navigatePhoto', navigateHandler);
    document.addEventListener('lumina:flag', flagHandler);
    document.addEventListener('lumina:rating', ratingHandler);
    return () => {
      entries.forEach(([ev, fn]) => document.removeEventListener(ev, fn));
      document.removeEventListener('lumina:tool', toolHandler);
      document.removeEventListener('lumina:navigatePhoto', navigateHandler);
      document.removeEventListener('lumina:flag', flagHandler);
      document.removeEventListener('lumina:rating', ratingHandler);
    };
  }, [hasImage, photoLoader, exportWithPrevious]);

  const isCompact = useMediaQuery(`(max-width: ${COMPACT_BREAKPOINT_PX}px)`);

  /*
   * Compact panels float over the canvas, so two open at once would bury the
   * image. Only one may show, and opening one closes the other.
   */
  const showRightPanel = isRightPanelOpen;
  const showLeftPanel = isLeftPanelOpen && (!isCompact || !isRightPanelOpen);
  const isAnyPanelOverlaid = isCompact && (showLeftPanel || showRightPanel);

  /** In compact mode the panels float, so tapping the scrim closes them. */
  function closeOverlaidPanels(): void {
    if (isLeftPanelOpen) toggleLeftPanel();
    if (isRightPanelOpen) toggleRightPanel();
  }

  return (
    <div
      className={styles.shell}
      data-theme={theme}
      data-module={module}
      style={
        {
          '--left-panel-w': `${leftPanelWidth}px`,
          '--right-panel-w': `${rightPanelWidth}px`,
        } as object
      }
    >
      <a href="#main-content" className={styles.skipLink}>
        Skip to content
      </a>
      <header className={styles.topbar}>
        <div className={styles.menuRow}>
          <MenuBar />
        </div>
        <div className={styles.toolRow}>
          <div className={styles.topbarLeft}>
            <span className={styles.brand}>Lumina</span>
          </div>
          <div className={styles.topbarCenter}>
            <ModuleSwitch />
          </div>
          <div className={styles.topbarRight}>
            <VersionsPopover />
            <SyncPanel />
            <JobsPill />
            <button
              type="button"
              className={styles.helpBtn}
              onClick={() => tutorial.show()}
              aria-label="Show tutorial"
              title="Help / tutorial"
            >
              ?
            </button>
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                const el = document.documentElement;
                el.classList.add('theme-fade');
                toggleTheme();
                window.setTimeout(() => el.classList.remove('theme-fade'), 450);
              }}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? '☀' : '🌙'}
            </button>
            {module === 'develop' && (
              <ExportDropdown
                hasImage={hasImage}
                onOpenDialog={() => setIsExportOpen(true)}
                onExportPrevious={() => void exportWithPrevious()}
                onOpenPrint={() => useUiStore.getState().setModule('print')}
                hasPreviousPrefs={!!loadExportPrefs()}
              />
            )}
          </div>
        </div>
      </header>

      {!isCompact && !showLeftPanel && <ResizeHandle side="left" />}
      {showLeftPanel && module === 'develop' && (
        <>
          <aside className={styles.leftPanel} aria-label="Presets">
            <AiPanel renderer={renderer} />
            <PresetsPanel />
          </aside>
          {!isCompact && <ResizeHandle side="left" />}
        </>
      )}

      <main
        id="main-content"
        className={`${styles.center} ${module !== 'develop' ? styles.centerFill : ''}`}
        aria-label={
          module === 'develop'
            ? 'Image'
            : module === 'print'
              ? 'Print'
              : module === 'cull'
                ? 'Cull'
                : 'Photo grid'
        }
      >
        {module === 'develop' || module === 'print' ? (
          <>
            <Viewport onRendererChange={handleRendererChange} onFillAt={handleFillAt} />
            <PhotoOpener loader={photoLoader} />
            {isCropping && hasImage && <CropTool />}
            {isRetouching && hasImage && <SpotOverlay />}
            {isRemoving && hasImage && <RemoveOverlay />}
            {!isCropping && hasImage && maskSelectedId !== null && isMaskOverlayShown && (
              <MaskOverlay />
            )}
            {module === 'print' && (
              <PrintView renderer={renderer} hasImage={hasImage} fileName={fileName} />
            )}
          </>
        ) : module === 'cull' ? (
          <CullView />
        ) : (
          <LibraryGrid loader={photoLoader} />
        )}
      </main>

      {isAnyPanelOverlaid && (
        <button
          type="button"
          className={styles.scrim}
          aria-label="Close panels"
          onClick={closeOverlaidPanels}
        />
      )}

      {!isCompact && !showRightPanel && module === 'develop' && <ResizeHandle side="right" />}
      {showRightPanel && module === 'develop' && (
        <>
          {!isCompact && <ResizeHandle side="right" />}
          <aside className={styles.rightPanel} aria-label="Adjustments">
            <BubbleSection id="histogram" label="Histogram">
              <Histogram renderer={renderer} />
              <div className={styles.quickToolbar}>
                <button
                  type="button"
                  className={`${styles.quickToolBtn} ${isCropping ? styles.quickToolBtnActive : ''}`}
                  title="Crop (R)"
                  disabled={!hasImage}
                  onClick={() => {
                    if (hasImage) {
                      if (isCropping) useToolStore.getState().stopCrop();
                      else useToolStore.getState().startCrop();
                    }
                  }}
                >
                  ⊡ Crop
                </button>
                <button
                  type="button"
                  className={`${styles.quickToolBtn} ${isRetouching ? styles.quickToolBtnActive : ''}`}
                  title="Spot correction (H)"
                  disabled={!hasImage}
                  onClick={() => {
                    if (hasImage) {
                      const t = useToolStore.getState();
                      if (t.isRetouching) t.stopRetouch();
                      else t.startRetouch();
                    }
                  }}
                >
                  ✦ Spot
                </button>
                <button
                  type="button"
                  className={`${styles.quickToolBtn} ${isBrushingMask ? styles.quickToolBtnActive : ''}`}
                  title="Mask brush"
                  disabled={!hasImage}
                  onClick={() => {
                    if (hasImage) {
                      const t = useToolStore.getState();
                      if (t.isBrushingMask) t.stopBrushMask();
                      else t.startBrushMask();
                    }
                  }}
                >
                  ◎ Mask
                </button>
                <button
                  type="button"
                  className={`${styles.quickToolBtn} ${softProofing ? styles.quickToolBtnActive : ''}`}
                  title="Soft proofing gamut warning (S)"
                  disabled={!hasImage}
                  onClick={toggleSoftProofing}
                >
                  ◈ Proof
                </button>
              </div>
              {isCropping && hasImage && <CropPanel />}
              {isRetouching && hasImage && <RetouchPanel />}
            </BubbleSection>

            <BubbleSection id="basic" label="Basic">
              <TreatmentToggle />
              <BasicPanel renderer={renderer} include={['whiteBalance', 'tone', 'presence']} />
            </BubbleSection>

            <BubbleSection id="toneCurve" label="Tone Curve" defaultOpen={false}>
              <CurveEditor />
            </BubbleSection>

            <BubbleSection id="hsl" label="HSL / Color">
              <div className={styles.tabBar}>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${hslView === 'hsl' ? styles.tabBtnActive : ''}`}
                  onClick={() => setHslView('hsl')}
                >
                  HSL
                </button>
                <button
                  type="button"
                  className={`${styles.tabBtn} ${hslView === 'color' ? styles.tabBtnActive : ''}`}
                  onClick={() => setHslView('color')}
                >
                  Color
                </button>
              </div>
              {hslView === 'hsl' ? (
                <>
                  <div className={styles.tabBar} style={{ marginTop: 2 }}>
                    {(['hue', 'sat', 'lum', 'all'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`${styles.tabBtn} ${hslSubTab === t ? styles.tabBtnActive : ''}`}
                        onClick={() => setHslSubTab(t)}
                      >
                        {t === 'hue' ? 'Hue' : t === 'sat' ? 'Sat' : t === 'lum' ? 'Lum' : 'All'}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`${styles.tabBtn} ${isTAT ? styles.tabBtnActive : ''}`}
                      title="Targeted Adjustment Tool: click on the photo to pick a colour, drag up/down to adjust"
                      onClick={() => {
                        if (isTAT) useToolStore.getState().stopTAT();
                        else
                          useToolStore
                            .getState()
                            .startTAT(
                              hslSubTab === 'all' ? 'sat' : (hslSubTab as 'hue' | 'sat' | 'lum'),
                            );
                      }}
                    >
                      ⊕ TAT{isTAT ? ` (${tatMode})` : ''}
                    </button>
                  </div>
                  <BasicPanel
                    renderer={renderer}
                    include={
                      hslSubTab === 'hue'
                        ? ['hslHue']
                        : hslSubTab === 'sat'
                          ? ['hslSat']
                          : hslSubTab === 'lum'
                            ? ['hslLum']
                            : ['hslHue', 'hslSat', 'hslLum']
                    }
                  />
                </>
              ) : (
                <HslColorPanel />
              )}
            </BubbleSection>

            {bwAmount > 0 && (
              <BubbleSection id="bwMix" label="B&W Mix">
                <BasicPanel renderer={renderer} include={['bwMix']} />
              </BubbleSection>
            )}

            <BubbleSection id="grading" label="Color Grading" defaultOpen={false}>
              <ColorWheels />
              <details className={colorWheelStyles.more}>
                <summary>Exact values</summary>
                <BasicPanel
                  renderer={renderer}
                  include={['gradeShadows', 'gradeMidtones', 'gradeHighlights']}
                />
              </details>
            </BubbleSection>

            <BubbleSection id="detail" label="Detail" defaultOpen={false}>
              <BasicPanel renderer={renderer} include={['detail']} />
            </BubbleSection>

            <BubbleSection id="lens" label="Lens Correction" defaultOpen={false}>
              <BasicPanel renderer={renderer} include={['lensCorrections']} />
            </BubbleSection>

            <BubbleSection id="perspective" label="Transform" defaultOpen={false}>
              <GeometryControls />
              <UprightPresets />
              <BasicPanel renderer={renderer} include={['perspective']} />
            </BubbleSection>

            <BubbleSection id="effects" label="Effects" defaultOpen={false}>
              <BasicPanel renderer={renderer} include={['effects', 'grain']} />
            </BubbleSection>

            <BubbleSection id="calibration" label="Calibration" defaultOpen={false}>
              <DcpProfilePicker />
              <BasicPanel renderer={renderer} include={['calibration']} />
            </BubbleSection>

            <BubbleSection id="masks" label="Masking" defaultOpen={false}>
              <MasksPanel renderer={renderer} />
              <RedEyePanel />
              <FillPanel />
              <RemovePanel onRemove={handleRemove} />
            </BubbleSection>

            <BubbleSection id="info" label="Info" defaultOpen={false}>
              <SnapshotsPanel />
              <MetadataPanel />
              <HistoryPanel />
              <BasicPanel renderer={renderer} include={['demosaicQual']} />
            </BubbleSection>
          </aside>
        </>
      )}

      {isFilmstripOpen && <Filmstrip loader={photoLoader} />}

      {isExportOpen && renderer && hasImage && (
        <ExportDialog
          renderer={renderer}
          fileName={fileName}
          onClose={() => setIsExportOpen(false)}
        />
      )}

      {isCheatSheetOpen && <CheatSheet onClose={() => setIsCheatSheetOpen(false)} />}

      {isCommandPaletteOpen && (
        <CommandPalette
          onClose={() => setIsCommandPaletteOpen(false)}
          onOpenCheatSheet={() => setIsCheatSheetOpen(true)}
        />
      )}

      {tutorial.open && <TutorialOverlay module={module} onClose={tutorial.dismiss} />}
    </div>
  );
}
