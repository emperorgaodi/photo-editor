/**
 * The application frame: top bar, side panels, canvas area and filmstrip.
 *
 * Owns layout only. Module content is rendered by the Library and Develop
 * features; this file must not accumulate editing logic.
 */
import { useEffect, useState } from 'react';
import styles from '@/app/AppShell.module.css';
import { BasicPanelStub } from '@/app/BasicPanelStub';
import { ModuleSwitch } from '@/app/ModuleSwitch';
import { PhotoLoader } from '@/app/photoLoader';
import { PhotoOpener } from '@/app/PhotoOpener';
import { ResizeHandle } from '@/app/ResizeHandle';
import { Viewport } from '@/app/Viewport';
import { COMPACT_BREAKPOINT_PX, useUiStore } from '@/store/uiStore';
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
  const [photoLoader] = useState(
    () =>
      new PhotoLoader({
        createDecoder,
        onImageSize: (size) => useViewStore.getState().setImageSize(size),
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
          <section className={styles.panelSection} aria-labelledby="presets-heading">
            <h2 id="presets-heading" className={styles.panelHeading}>
              Presets
            </h2>
            <p className={styles.panelNote}>Built-in and saved presets arrive in M3.</p>
          </section>
        </aside>
      )}

      <main className={styles.center} aria-label={module === 'develop' ? 'Image' : 'Photo grid'}>
        {module === 'develop' ? (
          <>
            <Viewport onRendererChange={photoLoader.attachRenderer} />
            <PhotoOpener loader={photoLoader} />
          </>
        ) : (
          <p className={styles.centerHint}>The photo grid arrives in M6.</p>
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
            <BasicPanelStub />
          </aside>
        </>
      )}

      {isFilmstripOpen && (
        <footer className={styles.filmstrip} aria-label="Filmstrip">
          <span>Imported photos appear here in M6.</span>
        </footer>
      )}
    </div>
  );
}
