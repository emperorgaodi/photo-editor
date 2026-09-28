/**
 * What the UI needs to know about opening photos: whether one is loading, which
 * is displayed, and the last error. Session-only. The loading itself lives in
 * `app/photoLoader.ts`; this store only reflects it.
 */
import { create } from 'zustand';

export type PhotoStatus = 'idle' | 'loading';

interface PhotoState {
  status: PhotoStatus;
  /** Name of the photo on screen, or `null`. */
  fileName: string | null;
  /** Name of the photo being opened, or `null`. */
  loadingFileName: string | null;
  /** A message to show the user, or `null`. */
  error: string | null;
  startLoading: (fileName: string) => void;
  finishLoading: (fileName: string) => void;
  /** Ends loading with a message. The previously displayed photo stays. */
  failLoading: (message: string) => void;
  dismissError: () => void;
}

export const usePhotoStore = create<PhotoState>()((set) => ({
  status: 'idle',
  fileName: null,
  loadingFileName: null,
  error: null,
  startLoading: (loadingFileName) => set({ status: 'loading', loadingFileName, error: null }),
  finishLoading: (fileName) => set({ status: 'idle', loadingFileName: null, fileName }),
  failLoading: (error) => set({ status: 'idle', loadingFileName: null, error }),
  dismissError: () => set({ error: null }),
}));
