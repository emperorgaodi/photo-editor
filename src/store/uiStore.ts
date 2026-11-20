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
export type AppModule = 'library' | 'develop' | 'cull' | 'print';

export const LEFT_PANEL_MIN_WIDTH = 320;
export const LEFT_PANEL_MAX_WIDTH = 520;
export const LEFT_PANEL_DEFAULT_WIDTH = 320;

export const RIGHT_PANEL_MIN_WIDTH = 320;
export const RIGHT_PANEL_MAX_WIDTH = 520;
export const RIGHT_PANEL_DEFAULT_WIDTH = 320;

export const FILMSTRIP_MIN_HEIGHT = 40;
export const FILMSTRIP_MAX_HEIGHT = 200;
export const FILMSTRIP_DEFAULT_HEIGHT = 96;

/** Viewport width at or below which side panels become overlays. */
export const COMPACT_BREAKPOINT_PX = 900;

/** Right-panel layout style. 'classic' = collapsible sections, 'modern' = single scrollable accordion. */
export type LayoutStyle = 'classic' | 'modern';

export type AppTheme = 'dark' | 'light';

interface UiState {
  module: AppModule;
  layoutStyle: LayoutStyle;
  theme: AppTheme;
  isLeftPanelOpen: boolean;
  isRightPanelOpen: boolean;
  isFilmstripOpen: boolean;
  leftPanelWidth: number;
  rightPanelWidth: number;
  filmstripHeight: number;
  /** Section IDs whose effects are bypassed during rendering. */
  disabledSections: string[];
  setModule: (module: AppModule) => void;
  setLayoutStyle: (style: LayoutStyle) => void;
  toggleTheme: () => void;
  toggleLeftPanel: () => void;
  toggleRightPanel: () => void;
  toggleFilmstrip: () => void;
  setLeftPanelWidth: (width: number) => void;
  setRightPanelWidth: (width: number) => void;
  setFilmstripHeight: (height: number) => void;
  toggleSection: (id: string) => void;
  /** Soft proofing gamut warning (S key in Develop). Not persisted. */
  softProofing: boolean;
  toggleSoftProofing: () => void;
}

/** Clamps `value` into the inclusive range [`min`, `max`]. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      module: 'develop',
      layoutStyle: 'classic',
      theme: 'light',
      isLeftPanelOpen: true,
      isRightPanelOpen: true,
      isFilmstripOpen: true,
      leftPanelWidth: LEFT_PANEL_DEFAULT_WIDTH,
      rightPanelWidth: RIGHT_PANEL_DEFAULT_WIDTH,
      filmstripHeight: FILMSTRIP_DEFAULT_HEIGHT,
      disabledSections: [],
      setModule: (module) => set({ module }),
      setLayoutStyle: (layoutStyle) => set({ layoutStyle }),
      toggleTheme: () => set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' })),
      toggleLeftPanel: () => set((s) => ({ isLeftPanelOpen: !s.isLeftPanelOpen })),
      toggleRightPanel: () => set((s) => ({ isRightPanelOpen: !s.isRightPanelOpen })),
      toggleFilmstrip: () => set((s) => ({ isFilmstripOpen: !s.isFilmstripOpen })),
      setLeftPanelWidth: (width) =>
        set({ leftPanelWidth: clamp(width, LEFT_PANEL_MIN_WIDTH, LEFT_PANEL_MAX_WIDTH) }),
      setRightPanelWidth: (width) =>
        set({ rightPanelWidth: clamp(width, RIGHT_PANEL_MIN_WIDTH, RIGHT_PANEL_MAX_WIDTH) }),
      setFilmstripHeight: (height) =>
        set({ filmstripHeight: clamp(height, FILMSTRIP_MIN_HEIGHT, FILMSTRIP_MAX_HEIGHT) }),
      toggleSection: (id) =>
        set((s) => ({
          disabledSections: s.disabledSections.includes(id)
            ? s.disabledSections.filter((x) => x !== id)
            : [...s.disabledSections, id],
        })),
      softProofing: false,
      toggleSoftProofing: () => set((s) => ({ softProofing: !s.softProofing })),
    }),
    {
      name: 'photo-editor.ui',
      version: 2,
      storage: createJSONStorage(() => safeStorage as Storage),
    },
  ),
);
