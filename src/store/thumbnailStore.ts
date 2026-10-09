/**
 * Object URLs for library thumbnails (M6). The grid asks for a photo's thumbnail
 * by id; the first request generates + caches it (see `library/thumbnails.ts`)
 * and exposes an object URL for an <img>. Session-only: URLs live until reload.
 */
import { create } from 'zustand';
import { getThumbnail } from '@/library/thumbnails';

/** Ids currently being generated. */
const inFlight = new Set<string>();
/** Pending ids waiting for a free slot. */
const pending: string[] = [];
/** Max simultaneous thumbnail decodes (createImageBitmap is CPU-heavy). */
const MAX_CONCURRENT = 4;

interface ThumbnailState {
  /** Photo id → object URL for its thumbnail (absent until ready). */
  urls: Record<string, string>;
  /** Ensures a thumbnail exists for `id`; sets its URL when ready. Idempotent. */
  request: (id: string) => void;
}

let _set: ((updater: (s: ThumbnailState) => Partial<ThumbnailState>) => void) | null = null;

function generate(id: string): void {
  inFlight.add(id);
  void getThumbnail(id)
    .then((blob) => {
      if (blob && _set)
        _set((state) => ({ urls: { ...state.urls, [id]: URL.createObjectURL(blob) } }));
    })
    .finally(() => {
      inFlight.delete(id);
      const next = pending.shift();
      if (next) generate(next);
    });
}

export const useThumbnailStore = create<ThumbnailState>()((set, get) => {
  _set = set;
  return {
    urls: {},
    request: (id) => {
      if (get().urls[id] || inFlight.has(id) || pending.includes(id)) return;
      if (inFlight.size < MAX_CONCURRENT) {
        generate(id);
      } else {
        pending.push(id);
      }
    },
  };
});
