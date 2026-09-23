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
  /** True while the crop overlay is active. */
  isCropping: boolean;
  startCrop: () => void;
  stopCrop: () => void;
  /** True while the next canvas click should sample a colour-range mask's target colour. */
  isPickingMaskColor: boolean;
  startMaskColorPick: () => void;
  stopMaskColorPick: () => void;
}

export const useToolStore = create<ToolState>()((set) => ({
  isPickingWhiteBalance: false,
  startWhiteBalancePick: () => set({ isPickingWhiteBalance: true, isPickingMaskColor: false }),
  stopWhiteBalancePick: () => set({ isPickingWhiteBalance: false }),
  isCropping: false,
  // Cropping and the eyedroppers are mutually exclusive canvas tools.
  startCrop: () => set({ isCropping: true, isPickingWhiteBalance: false, isPickingMaskColor: false }),
  stopCrop: () => set({ isCropping: false }),
  isPickingMaskColor: false,
  startMaskColorPick: () => set({ isPickingMaskColor: true, isPickingWhiteBalance: false }),
  stopMaskColorPick: () => set({ isPickingMaskColor: false }),
}));
