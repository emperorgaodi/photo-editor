/**
 * A `Storage`-shaped wrapper that never throws.
 *
 * Reading or writing `localStorage` throws in private windows, when site data
 * is blocked, and when the quota is full. UI preferences are not worth crashing
 * the editor over, so every access degrades to an in-memory copy instead.
 */

const memoryFallback = new Map<string, string>();

/** Returns `localStorage` if it is readable and writable, otherwise `null`. */
function probeLocalStorage(): Storage | null {
  try {
    const probeKey = '__probe__';
    localStorage.setItem(probeKey, probeKey);
    localStorage.removeItem(probeKey);
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Storage that falls back to an in-memory map when the browser denies access.
 * Values then live for the session only, which is the correct degraded
 * behaviour for preferences.
 */
export const safeStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
  getItem(key) {
    const store = probeLocalStorage();
    if (!store) return memoryFallback.get(key) ?? null;
    try {
      return store.getItem(key);
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  },
  setItem(key, value) {
    memoryFallback.set(key, value);
    try {
      probeLocalStorage()?.setItem(key, value);
    } catch {
      // Quota exceeded or access denied — the memory copy above is enough.
    }
  },
  removeItem(key) {
    memoryFallback.delete(key);
    try {
      probeLocalStorage()?.removeItem(key);
    } catch {
      // Nothing useful to do; the value is already gone from memory.
    }
  },
};
