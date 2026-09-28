/**
 * The EXIF metadata of the photo on screen, for the Metadata panel (M6).
 * Session-only: metadata is derived from the file, not an edit, so it is never
 * persisted or undone. Set when a photo opens, cleared while one loads.
 */
import { create } from 'zustand';
import type { PhotoMetadata } from '@/io/exif';

interface MetadataState {
  /** Metadata of the current photo, or null while none is loaded/parsed. */
  metadata: PhotoMetadata | null;
  setMetadata: (metadata: PhotoMetadata | null) => void;
}

export const useMetadataStore = create<MetadataState>()((set) => ({
  metadata: null,
  setMetadata: (metadata) => set({ metadata }),
}));
