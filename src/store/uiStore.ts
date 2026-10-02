/**
 * UI shell state: which module is active, panel visibility and panel sizing.
 *
 * Deliberately separate from photo and edit state so that clearing a catalog
 * never disturbs the user's layout, and so layout changes never invalidate the
 * render pipeline's subscriptions.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from '@/store/safeStorage';

/** Top-level modules the app switches between. */
export type AppModule = 'library' | 'develop';

export const LEFT_PANEL_MIN_WIDTH = 180;
export const LEFT_PANEL_MAX_WIDTH = 360;
export const LEFT_PANEL_DEFAULT_WIDTH = 220;

export const RIGHT_PANEL_MIN_WIDTH = 240;
export const RIGHT_PANEL_MAX_WIDTH = 520;
export const RIGHT_PANEL_DEFAULT_WIDTH = 300;

/** Viewport width at or below which side panels become overlays. */
export const COMPACT_BREAKPOINT_PX = 900;

interface UiState {
  module: AppModule;
  isLeftPanelOpen: boolean;
  isRightPanelOpen: boolean;
  isFilmstripOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  setModule: (module: AppModule) => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  toggleFilmstrip: () => void;
  setLeftPanelWidth: (width: number) => void;
  setRightPanelWidth: (width: number) => void;
}

/** Clamps `value` into the inclusive range [`min`, `max`]. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      module: 'develop',
      isLeftPanelOpen: true,
      isRightPanelOpen: true,
      isFilmstripOpen: true,
      leftPanelWidth: LEFT_PANEL_DEFAULT_WIDTH,
      rightPanelWidth: RIGHT_PANEL_DEFAULT_WIDTH,
      setModule: (module) => set({ module }),
      toggleLeftPanel: () => set((s) => ({ isLeftPanelOpen: !s.isLeftPanelOpen })),
      toggleRightPanel: () => set((s) => ({ isRightPanelOpen: !s.isRightPanelOpen })),
      toggleFilmstrip: () => set((s) => ({ isFilmstripOpen: !s.isFilmstripOpen })),
      setLeftPanelWidth: (width) =>
        set({ leftPanelWidth: clamp(width, LEFT_PANEL_MIN_WIDTH, LEFT_PANEL_MAX_WIDTH) }),
      setRightPanelWidth: (width) =>
        set({ rightPanelWidth: clamp(width, RIGHT_PANEL_MIN_WIDTH, RIGHT_PANEL_MAX_WIDTH) }),
    }),
    {
      name: 'photo-editor.ui',
      version: 1,
      storage: createJSONStorage(() => safeStorage as Storage),
    },
  ),
);
