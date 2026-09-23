/**
 * Object URLs for library thumbnails (M6). The grid asks for a photo's thumbnail
 * by id; the first request generates + caches it (see `library/thumbnails.ts`)
 * and exposes an object URL for an <img>. Session-only: URLs live until reload.
 */
import { create } from 'zustand';
import { getThumbnail } from '@/library/thumbnails';

/** Ids currently being generated, so concurrent requests don't duplicate work. */
const inFlight = new Set<string>();

interface ThumbnailState {
  /** Photo id → object URL for its thumbnail (absent until ready). */
  urls: Record<string, string>;
  /** Ensures a thumbnail exists for `id`; sets its URL when ready. Idempotent. */
  request: (id: string) => void;
}

export const useThumbnailStore = create<ThumbnailState>()((set, get) => ({
  urls: {},
  request: (id) => {
    if (get().urls[id] || inFlight.has(id)) return;
    inFlight.add(id);
    void getThumbnail(id)
      .then((blob) => {
        if (blob) set((state) => ({ urls: { ...state.urls, [id]: URL.createObjectURL(blob) } }));
      })
      .finally(() => inFlight.delete(id));
  },
}));
