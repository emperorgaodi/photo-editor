/**
 * Transient tool state that a control and the canvas share — currently just the
 * white-balance eyedropper. Session-only; nothing here is worth persisting.
 */
import { create } from 'zustand';
import type { BrushDab } from '@/edits/mask';

/** One Remove brush dab; `stroke` marks the first dab of each pointer-down stroke. */
export interface RemoveDab extends BrushDab {
  stroke?: boolean;
}

export type CropOverlay = 'thirds' | 'golden' | 'diagonal' | 'none';
const CROP_OVERLAYS: readonly CropOverlay[] = ['thirds', 'golden', 'diagonal', 'none'];

interface ToolState {
  /** True while the next canvas click should sample a neutral white balance. */
  isPickingWhiteBalance: boolean;
  startWhiteBalancePick: () => void;
  stopWhiteBalancePick: () => void;
  /** True while the crop overlay is active. */
  isCropping: boolean;
  /** Crop aspect: 0 = free, -1 = original, else pixel width/height. */
  cropRatio: number;
  setCropRatio: (ratio: number) => void;
  cropOverlay: CropOverlay;
  cycleCropOverlay: () => void;
  startCrop: () => void;
  stopCrop: () => void;
  /** True while the next canvas click should sample a colour-range mask's target colour. */
  isPickingMaskColor: boolean;
  startMaskColorPick: () => void;
  stopMaskColorPick: () => void;
  /** True while canvas drags paint onto the selected brush mask. */
  isBrushingMask: boolean;
  /** Brush dab radius in normalised image units. */
  brushRadius: number;
  startBrushMask: () => void;
  stopBrushMask: () => void;
  setBrushRadius: (radius: number) => void;
  /** True while canvas clicks place retouch spots. */
  isRetouching: boolean;
  /** Whether new spots heal (blend) or clone (copy). */
  retouchKind: 'heal' | 'clone';
  /** Retouch spot radius in normalised image units. */
  retouchRadius: number;
  startRetouch: () => void;
  stopRetouch: () => void;
  setRetouchKind: (kind: 'heal' | 'clone') => void;
  setRetouchRadius: (radius: number) => void;
  /** Edge softness (0..1) given to new retouch spots. */
  retouchFeather: number;
  setRetouchFeather: (feather: number) => void;
  /** True while canvas clicks place red-eye correction spots. */
  isRedEyeing: boolean;
  /** Red-eye spot radius in normalised image units. */
  redEyeRadius: number;
  startRedEye: () => void;
  stopRedEye: () => void;
  setRedEyeRadius: (radius: number) => void;
  /** True while a canvas click removes a disc via content-aware fill. */
  isFilling: boolean;
  /** Content-aware-fill disc radius in normalised image units. */
  fillRadius: number;
  startFill: () => void;
  stopFill: () => void;
  setFillRadius: (radius: number) => void;
  /** True while canvas drags paint an area to remove (the Remove tool). */
  isRemoving: boolean;
  /** Remove brush radius in normalised image units (of the shorter side). */
  removeRadius: number;
  /** Strokes painted so far, as dabs in normalised image space; not yet removed. */
  removeDabs: RemoveDab[];
  startRemove: () => void;
  /** Leaves the tool and drops any strokes not yet removed. */
  stopRemove: () => void;
  setRemoveRadius: (radius: number) => void;
  addRemoveDab: (dab: RemoveDab) => void;
  /** Drops the most recent stroke (everything since the last pointer-down). */
  undoRemoveStroke: () => void;
  clearRemoveDabs: () => void;
  /** True while TAT (Targeted Adjustment Tool) is active — click to pick a hue, drag to adjust. */
  isTAT: boolean;
  /** Which HSL channel TAT adjusts: hue, sat or lum. */
  tatMode: 'hue' | 'sat' | 'lum';
  startTAT: (mode?: 'hue' | 'sat' | 'lum') => void;
  stopTAT: () => void;
  setTatMode: (mode: 'hue' | 'sat' | 'lum') => void;
}

/** Default brush radius (normalised image units). */
const DEFAULT_BRUSH_RADIUS = 0.05;

/** Turning any other tool on turns Remove off and discards its unapplied strokes. */
const REMOVE_OFF = { isRemoving: false, removeDabs: [] as RemoveDab[] };

export const useToolStore = create<ToolState>()((set) => ({
  isPickingWhiteBalance: false,
  startWhiteBalancePick: () =>
    set({
      isPickingWhiteBalance: true,
      isPickingMaskColor: false,
      isRetouching: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopWhiteBalancePick: () => set({ isPickingWhiteBalance: false }),
  isCropping: false,
  cropRatio: -1,
  setCropRatio: (cropRatio) => set({ cropRatio }),
  cropOverlay: 'thirds',
  cycleCropOverlay: () =>
    set((s) => ({
      cropOverlay:
        CROP_OVERLAYS[(CROP_OVERLAYS.indexOf(s.cropOverlay) + 1) % CROP_OVERLAYS.length]!,
    })),
  // Cropping and the eyedroppers are mutually exclusive canvas tools.
  startCrop: () =>
    set({
      isCropping: true,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isBrushingMask: false,
      isRetouching: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopCrop: () => set({ isCropping: false }),
  isPickingMaskColor: false,
  startMaskColorPick: () =>
    set({
      isPickingMaskColor: true,
      isPickingWhiteBalance: false,
      isBrushingMask: false,
      isRetouching: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopMaskColorPick: () => set({ isPickingMaskColor: false }),
  isBrushingMask: false,
  brushRadius: DEFAULT_BRUSH_RADIUS,
  startBrushMask: () =>
    set({
      isBrushingMask: true,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isCropping: false,
      isRetouching: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopBrushMask: () => set({ isBrushingMask: false }),
  setBrushRadius: (radius) => set({ brushRadius: Math.min(0.5, Math.max(0.005, radius)) }),
  isRetouching: false,
  retouchKind: 'heal',
  retouchRadius: DEFAULT_BRUSH_RADIUS,
  startRetouch: () =>
    set({
      isRetouching: true,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isCropping: false,
      isBrushingMask: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopRetouch: () => set({ isRetouching: false }),
  setRetouchKind: (retouchKind) => set({ retouchKind }),
  setRetouchRadius: (radius) => set({ retouchRadius: Math.min(0.5, Math.max(0.005, radius)) }),
  retouchFeather: 0.5,
  setRetouchFeather: (retouchFeather) => set({ retouchFeather }),
  isRedEyeing: false,
  redEyeRadius: DEFAULT_BRUSH_RADIUS,
  startRedEye: () =>
    set({
      isRedEyeing: true,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isCropping: false,
      isBrushingMask: false,
      isRetouching: false,
      isFilling: false,
      ...REMOVE_OFF,
    }),
  stopRedEye: () => set({ isRedEyeing: false }),
  setRedEyeRadius: (radius) => set({ redEyeRadius: Math.min(0.5, Math.max(0.005, radius)) }),
  isFilling: false,
  fillRadius: DEFAULT_BRUSH_RADIUS,
  startFill: () =>
    set({
      isFilling: true,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isCropping: false,
      isBrushingMask: false,
      isRetouching: false,
      isRedEyeing: false,
      ...REMOVE_OFF,
    }),
  stopFill: () => set({ isFilling: false }),
  setFillRadius: (radius) => set({ fillRadius: Math.min(0.5, Math.max(0.005, radius)) }),
  isRemoving: false,
  removeRadius: DEFAULT_BRUSH_RADIUS,
  removeDabs: [],
  startRemove: () =>
    set({
      isRemoving: true,
      removeDabs: [],
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isCropping: false,
      isBrushingMask: false,
      isRetouching: false,
      isRedEyeing: false,
      isFilling: false,
      isTAT: false,
    }),
  stopRemove: () => set({ ...REMOVE_OFF }),
  setRemoveRadius: (radius) => set({ removeRadius: Math.min(0.5, Math.max(0.005, radius)) }),
  addRemoveDab: (dab) => set((s) => ({ removeDabs: [...s.removeDabs, dab] })),
  undoRemoveStroke: () =>
    set((s) => {
      // A stroke is a run of dabs; the viewport marks its first dab with `stroke: true`.
      let start = s.removeDabs.length - 1;
      while (start > 0 && !s.removeDabs[start]!.stroke) start--;
      return { removeDabs: s.removeDabs.slice(0, Math.max(0, start)) };
    }),
  clearRemoveDabs: () => set({ removeDabs: [] }),
  isTAT: false,
  tatMode: 'sat',
  startTAT: (mode) =>
    set((s) => ({
      isTAT: true,
      tatMode: mode ?? s.tatMode,
      isPickingWhiteBalance: false,
      isPickingMaskColor: false,
      isBrushingMask: false,
      isCropping: false,
      isRetouching: false,
      isRedEyeing: false,
      isFilling: false,
      ...REMOVE_OFF,
    })),
  stopTAT: () => set({ isTAT: false }),
  setTatMode: (tatMode) => set({ tatMode }),
}));
