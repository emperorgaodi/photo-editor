/**
 * The application frame: top bar, side panels, canvas area and filmstrip.
 *
 * Owns layout only. Module content is rendered by the Library and Develop
 * features; this file must not accumulate editing logic.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import styles from '@/app/AppShell.module.css';
import { BasicPanel } from '@/app/BasicPanel';
import { CropTool } from '@/app/CropTool';
import { MaskOverlay } from '@/app/MaskOverlay';
import { LibraryGrid } from '@/app/LibraryGrid';
import { MasksPanel } from '@/app/MasksPanel';
import { MetadataPanel } from '@/app/MetadataPanel';
import { RetouchPanel } from '@/app/RetouchPanel';
import { CurveEditor } from '@/app/CurveEditor';
import { LooksControl } from '@/app/LooksControl';
import { ExportDialog } from '@/app/ExportDialog';
import { GeometryControls } from '@/app/GeometryControls';
import { HistoryPanel } from '@/app/HistoryPanel';
import { ModuleSwitch } from '@/app/ModuleSwitch';
import { restoreLastPhoto, startEditAutosave } from '@/app/editPersistence';
import { PhotoLoader } from '@/app/photoLoader';
import { PresetsPanel } from '@/app/PresetsPanel';
import { PhotoOpener } from '@/app/PhotoOpener';
import { isModKey } from '@/app/platform';
import { isEditableTarget } from '@/app/viewInput';
import { ResizeHandle } from '@/app/ResizeHandle';
import { VersionsPopover } from '@/app/VersionsPopover';
import { JobsPill } from '@/app/JobsPill';
import { Viewport } from '@/app/Viewport';
import { Histogram } from '@/ui/Histogram';
import { outputSize } from '@/edits/geometry';
import type { Renderer } from '@/engine/renderer';
import type { Size } from '@/engine/view';
import { COMPACT_BREAKPOINT_PX, useUiStore } from '@/store/uiStore';
import { useEditStore } from '@/store/editStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useToolStore } from '@/store/toolStore';
import { useVersionStore } from '@/store/versionStore';
import { useViewStore } from '@/store/viewStore';
import { createDecoder } from '@/io/decoder';
import { usePhotoStore } from '@/store/photoStore';
import { useMediaQuery } from '@/ui/useMediaQuery';

export function AppShell() {
  const module = useUiStore((state) => state.module);
  const isLeftPanelOpen = useUiStore((state) => state.isLeftPanelOpen);
  const isRightPanelOpen = useUiStore((state) => state.isRightPanelOpen);
  const isFilmstripOpen = useUiStore((state) => state.isFilmstripOpen);
  const rightPanelWidth = useUiStore((state) => state.rightPanelWidth);
  const toggleLeftPanel = useUiStore((state) => state.toggleLeftPanel);
  const toggleRightPanel = useUiStore((state) => state.toggleRightPanel);
  const toggleFilmstrip = useUiStore((state) => state.toggleFilmstrip);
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

  // Crop/rotate change the displayed size, so re-fit the view to the new output.
  useEffect(() => {
    const source = sourceSizeRef.current;
    if (source) useViewStore.getState().setImageSize(outputSize(source, geometry));
  }, [geometry]);

  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const isCropping = useToolStore((state) => state.isCropping);
  const maskSelectedId = useMaskUiStore((state) => state.selectedId);
  const isMaskOverlayShown = useMaskUiStore((state) => state.isOverlayShown);
  const hasImage = useViewStore((state) => state.image !== null);
  const fileName = usePhotoStore((state) => state.fileName);

  // The loader still owns the renderer for re-uploads; export also needs it to read pixels.
  const handleRendererChange = useCallback(
    (next: Renderer | null) => {
      photoLoader.attachRenderer(next);
      setRenderer(next);
    },
    [photoLoader],
  );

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
        if (useViewStore.getState().image !== null) useEditStore.getState().pasteSettings();
        return;
      }
      if (isModKey(event) && key === 'e') {
        event.preventDefault(); // Otherwise Ctrl/⌘+E can trigger a browser action.
        if (useViewStore.getState().image !== null) setIsExportOpen(true);
        return;
      }
      if (isModKey(event) || event.altKey || isEditableTarget(event.target)) return;
      // Bare keys, so ignore them while typing.
      if (key === 'j') {
        if (useViewStore.getState().image !== null) useViewStore.getState().toggleClipping();
      } else if (key === '\\') {
        if (useViewStore.getState().image !== null) useViewStore.getState().toggleBefore();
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
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const isCompact = useMediaQuery(`(max-width: ${COMPACT_BREAKPOINT_PX}px)`);

  /*
   * Compact panels float over the canvas, so two open at once would bury the
   * image. Only one may show, and opening one closes the other.
   */
  const showRightPanel = isRightPanelOpen;
  const showLeftPanel = isLeftPanelOpen && (!isCompact || !isRightPanelOpen);
  const isAnyPanelOverlaid = isCompact && (showLeftPanel || showRightPanel);

  function handleToggleLeftPanel(): void {
    if (isCompact && !isLeftPanelOpen && isRightPanelOpen) toggleRightPanel();
    toggleLeftPanel();
  }

  function handleToggleRightPanel(): void {
    if (isCompact && !isRightPanelOpen && isLeftPanelOpen) toggleLeftPanel();
    toggleRightPanel();
  }

  /** In compact mode the panels float, so tapping the scrim closes them. */
  function closeOverlaidPanels(): void {
    if (isLeftPanelOpen) toggleLeftPanel();
    if (isRightPanelOpen) toggleRightPanel();
  }

  return (
    <div className={styles.shell} style={{ '--right-panel-w': `${rightPanelWidth}px` } as object}>
      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.iconButton}
          aria-pressed={isLeftPanelOpen}
          aria-label="Toggle left panel"
          onClick={handleToggleLeftPanel}
        >
          ◧
        </button>
        <span className={styles.brand}>photo-editor</span>
        <div className={styles.spacer} />
        <ModuleSwitch />
        <div className={styles.spacer} />
        <VersionsPopover />
        <JobsPill />
        <button
          type="button"
          className={styles.textButton}
          onClick={() => setIsExportOpen(true)}
          disabled={!hasImage}
        >
          Export
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-pressed={isFilmstripOpen}
          aria-label="Toggle filmstrip"
          onClick={toggleFilmstrip}
        >
          ▤
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-pressed={isRightPanelOpen}
          aria-label="Toggle right panel"
          onClick={handleToggleRightPanel}
        >
          ◨
        </button>
      </header>

      {showLeftPanel && (
        <aside className={styles.leftPanel} aria-label="Navigator and presets">
          <section className={styles.panelSection} aria-labelledby="navigator-heading">
            <h2 id="navigator-heading" className={styles.panelHeading}>
              Navigator
            </h2>
            <p className={styles.panelNote}>Zoom preview arrives with the viewport in M1.</p>
          </section>
          <PresetsPanel />
        </aside>
      )}

      <main className={styles.center} aria-label={module === 'develop' ? 'Image' : 'Photo grid'}>
        {module === 'develop' ? (
          <>
            <Viewport onRendererChange={handleRendererChange} />
            <PhotoOpener loader={photoLoader} />
            {isCropping && hasImage && <CropTool />}
            {!isCropping && hasImage && maskSelectedId !== null && isMaskOverlayShown && (
              <MaskOverlay />
            )}
          </>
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

      {showRightPanel && (
        <>
          {!isCompact && <ResizeHandle />}
          <aside className={styles.rightPanel} aria-label="Adjustments">
            <Histogram renderer={renderer} />
            <MetadataPanel />
            <GeometryControls />
            <BasicPanel renderer={renderer} />
            <CurveEditor />
            <LooksControl />
            <MasksPanel />
            <RetouchPanel />
            <HistoryPanel />
          </aside>
        </>
      )}

      {isFilmstripOpen && (
        <footer className={styles.filmstrip} aria-label="Filmstrip">
          <span>Imported photos appear here in M6.</span>
        </footer>
      )}

      {isExportOpen && renderer && hasImage && (
        <ExportDialog
          renderer={renderer}
          fileName={fileName}
          onClose={() => setIsExportOpen(false)}
        />
      )}
    </div>
  );
}
