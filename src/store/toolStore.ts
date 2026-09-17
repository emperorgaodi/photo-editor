/**
 * Transient tool state that a control and the canvas share — currently just the
 * white-balance eyedropper. Session-only; nothing here is worth persisting.
 */
import { create } from 'zustand';

interface ToolState {
  /** True while the next canvas click should sample a neutral white balance. */
  isPickingWhiteBalance: boolean;
  startWhiteBalancePick: () => void;
  stopWhiteBalancePick: () => void;
}

export const useToolStore = create<ToolState>()((set) => ({
  isPickingWhiteBalance: false,
  startWhiteBalancePick: () => set({ isPickingWhiteBalance: true }),
  stopWhiteBalancePick: () => set({ isPickingWhiteBalance: false }),
}));
