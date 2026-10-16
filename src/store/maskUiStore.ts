/**
 * Session UI state for local-adjustment editing: which local is selected in the
 * Masks panel, and whether its on-canvas overlay is shown. Not persisted (it is
 * view state, not an edit).
 */
import { create } from 'zustand';

interface MaskUiState {
  /** The local adjustment being edited, or null. */
  selectedId: string | null;
  /** The component of that local being edited; null = its first (own) mask. */
  componentId: string | null;
  selectComponent: (componentId: string | null) => void;
  /** Whether the selected mask's draggable overlay is drawn over the viewport. */
  isOverlayShown: boolean;
  /** Selects a local (or clears the selection); showing the overlay by default. */
  select: (id: string | null) => void;
  /** Shows or hides the overlay for the current selection. */
  setOverlay: (shown: boolean) => void;
  /** Toggles the overlay (the `O` shortcut). */
  toggleOverlay: () => void;
}

export const useMaskUiStore = create<MaskUiState>()((set) => ({
  selectedId: null,
  componentId: null,
  selectComponent: (componentId) => set({ componentId }),
  isOverlayShown: true,
  select: (id) => set({ selectedId: id, componentId: null, isOverlayShown: true }),
  setOverlay: (shown) => set({ isOverlayShown: shown }),
  toggleOverlay: () => set((state) => ({ isOverlayShown: !state.isOverlayShown })),
}));
