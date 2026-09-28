/** Subscribes a component to a CSS media query. */
import { useCallback, useSyncExternalStore } from 'react';

/**
 * Returns whether `query` currently matches, re-rendering on change.
 *
 * Uses `useSyncExternalStore` so the value is read during render rather than in
 * an effect, which avoids a first paint at the wrong breakpoint. Falls back to
 * `false` where `matchMedia` is unavailable (SSR, older jsdom).
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  }, [query]);

  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
