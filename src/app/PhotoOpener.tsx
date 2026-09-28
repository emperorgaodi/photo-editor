/**
 * Every way to open a photo in Develop — the empty-state button, Mod+O, and
 * dropping a file anywhere — plus loading and error feedback.
 *
 * All user-facing wording here is draft copy awaiting the owner's approval.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import styles from '@/app/PhotoOpener.module.css';
import { openPhotoWithPersistence } from '@/app/editPersistence';
import { isSuperseded, type PhotoLoader } from '@/app/photoLoader';
import { isModKey, modShortcutLabel } from '@/app/platform';
import { SUPPORTED_MIME_TYPES } from '@/io/imageFormat';
import { useLibraryStore } from '@/store/libraryStore';
import { usePhotoStore } from '@/store/photoStore';
import { useViewStore } from '@/store/viewStore';

export interface PhotoOpenerProps {
  loader: PhotoLoader;
}

const OPEN_SHORTCUT_KEY = 'o';
const ACCEPT = SUPPORTED_MIME_TYPES.join(',');

function describeOpenError(error: unknown, fileName: string): string {
  const reason = error instanceof Error ? ` ${error.message}` : '';
  return `Couldn't open "${fileName}".${reason}`;
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') ?? false;
}

export function PhotoOpener({ loader }: PhotoOpenerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const status = usePhotoStore((state) => state.status);
  const loadingFileName = usePhotoStore((state) => state.loadingFileName);
  const error = usePhotoStore((state) => state.error);
  const dismissError = usePhotoStore((state) => state.dismissError);
  const hasImage = useViewStore((state) => state.image !== null);

  const openFile = useCallback(
    async (file: File) => {
      usePhotoStore.getState().startLoading(file.name);
      try {
        await openPhotoWithPersistence((f) => loader.open(f), file);
        usePhotoStore.getState().finishLoading(file.name);
      } catch (caught) {
        // A newer open took over and owns the status now.
        if (isSuperseded(caught)) return;
        usePhotoStore.getState().failLoading(describeOpenError(caught, file.name));
      }
    },
    [loader],
  );

  // One file opens straight into Develop; several are imported into the library
  // (and the first is opened so there is something on screen).
  const handleFiles = useCallback(
    (files: readonly File[]) => {
      if (files.length === 0) return;
      if (files.length === 1) {
        void openFile(files[0]!);
        return;
      }
      void useLibraryStore.getState().importFiles(files);
      void openFile(files[0]!);
    },
    [openFile],
  );

  const showPicker = useCallback(() => inputRef.current?.click(), []);

  useEffect(() => {
    let dragDepth = 0;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!isModKey(event) || event.key.toLowerCase() !== OPEN_SHORTCUT_KEY) return;
      event.preventDefault(); // Otherwise the browser opens its own file dialog.
      showPicker();
    };
    // Drag events fire for every child crossed, so count depth instead of trusting one leave.
    const handleDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth += 1;
      setIsDraggingFile(true);
    };
    const handleDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setIsDraggingFile(false);
    };
    const handleDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // Required for the drop event to fire.
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const handleDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // Stop the browser navigating to the file.
      dragDepth = 0;
      setIsDraggingFile(false);
      const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : [];
      handleFiles(files);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('dragenter', handleDragEnter);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('dragenter', handleDragEnter);
      window.removeEventListener('dragleave', handleDragLeave);
      window.removeEventListener('dragover', handleDragOver);
      window.removeEventListener('drop', handleDrop);
    };
  }, [handleFiles, showPicker]);

  function handleInputChange(event: ChangeEvent<HTMLInputElement>): void {
    const files = event.target.files ? Array.from(event.target.files) : [];
    // Reset so choosing the same file again still fires a change.
    event.target.value = '';
    handleFiles(files);
  }

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={handleInputChange}
      />

      {!hasImage && status === 'idle' && (
        <div className={styles.emptyState}>
          <p className={styles.emptyText}>Drop a photo anywhere, or</p>
          <button type="button" className={styles.openButton} onClick={showPicker}>
            Open photo…
          </button>
          <p className={styles.shortcut}>{modShortcutLabel(OPEN_SHORTCUT_KEY)}</p>
        </div>
      )}

      {status === 'loading' && (
        <p className={styles.status} role="status">
          Opening {loadingFileName}…
        </p>
      )}

      {isDraggingFile && (
        <div className={styles.dropOverlay} aria-hidden="true">
          <p className={styles.dropText}>Drop to open</p>
        </div>
      )}

      {error && (
        <div className={styles.toast} role="alert">
          <p className={styles.toastText}>{error}</p>
          <button
            type="button"
            className={styles.toastDismiss}
            onClick={dismissError}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
}
