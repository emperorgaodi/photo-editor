/**
 * Drives a batch export (M6): renders the chosen photos to a ZIP and downloads
 * it, exposing live progress and a cancel. Session-only.
 */
import { create } from 'zustand';
import { downloadBlob } from '@/io/export';
import { exportPhotosToZip, type BatchProgress } from '@/library/batchExport';
import { useJobStore } from '@/store/jobStore';

/** Name of the downloaded archive. */
const ZIP_NAME = 'photos.zip';

interface BatchExportState {
  /** Live progress while exporting, else null. */
  progress: BatchProgress | null;
  /** Error message from the last run, or null. */
  error: string | null;
  /** Renders `ids` to a ZIP and downloads it. No-op if already running or empty. */
  run: (ids: readonly string[]) => void;
  /** Cancels a running export (stops before the next photo). */
  cancel: () => void;
}

let controller: AbortController | null = null;

export const useBatchExportStore = create<BatchExportState>()((set, get) => ({
  progress: null,
  error: null,
  run: (ids) => {
    if (get().progress || ids.length === 0) return;
    controller = new AbortController();
    const jobs = useJobStore.getState();
    const jobId = jobs.start({
      kind: 'export',
      label: `Exporting ${ids.length} photos`,
      cancel: () => controller?.abort(),
    });
    set({ progress: { done: 0, total: ids.length }, error: null });
    exportPhotosToZip(
      ids,
      (progress) => {
        set({ progress });
        jobs.update(jobId, {
          progress: progress.total > 0 ? progress.done / progress.total : 0,
        });
      },
      controller.signal,
    )
      .then((blob) => {
        downloadBlob(blob, ZIP_NAME);
        jobs.finish(jobId, 'done');
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') {
          jobs.finish(jobId, 'cancelled');
          return;
        }
        const message = caught instanceof Error ? caught.message : 'Export failed.';
        set({ error: message });
        jobs.finish(jobId, 'error', message);
      })
      .finally(() => {
        controller = null;
        set({ progress: null });
      });
  },
  cancel: () => controller?.abort(),
}));
