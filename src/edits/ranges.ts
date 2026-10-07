/**
 * The authoritative range table for every edit parameter, transcribed from
 * ARCHITECTURE §6. Sliders, validation and defaults all read from here, so the
 * documented ranges and the UI cannot drift apart.
 *
 * Framework-free (ARCHITECTURE §1). `EDIT_RANGES` is the single source of truth;
 * `EDIT_GROUPS` only adds display metadata (labels, formatting, panel grouping)
 * and references the same keys.
 */
import type { EditKey, EditParams } from '@/edits/types';

/** The numeric bounds and default for one field. */
export interface EditRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
}

/** Display metadata for one field in a panel. */
export interface EditFieldMeta {
  readonly key: EditKey;
  readonly label: string;
  /** Formats the slider readout, e.g. `+0.50`. */
  readonly format: (value: number) => string;
}

/** A labelled group of fields, one panel section. */
export interface EditGroup {
  readonly id: string;
  readonly label: string;
  readonly fields: readonly EditFieldMeta[];
}

/** Signed readout with `decimals` places, e.g. `+3`, `-1.50`, `0`. */
const signed =
  (decimals: number) =>
  (value: number): string =>
    `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;

/**
 * Bounds + defaults for every field. Typed as a full record, so leaving a field
 * out is a compile error — the table can never fall behind `EditParams`.
 */
export const EDIT_RANGES: Record<EditKey, EditRange> = {
  temperature: { min: -100, max: 100, step: 1, default: 0 },
  tint: { min: -100, max: 100, step: 1, default: 0 },
  exposure: { min: -5, max: 5, step: 0.05, default: 0 },
  contrast: { min: -100, max: 100, step: 1, default: 0 },
  highlights: { min: -100, max: 100, step: 1, default: 0 },
  shadows: { min: -100, max: 100, step: 1, default: 0 },
  whites: { min: -100, max: 100, step: 1, default: 0 },
  blacks: { min: -100, max: 100, step: 1, default: 0 },
  texture: { min: -100, max: 100, step: 1, default: 0 },
  clarity: { min: -100, max: 100, step: 1, default: 0 },
  dehaze: { min: -100, max: 100, step: 1, default: 0 },
  sharpness: { min: 0, max: 100, step: 1, default: 0 },
  noiseReduction: { min: 0, max: 100, step: 1, default: 0 },
  vibrance: { min: -100, max: 100, step: 1, default: 0 },
  saturation: { min: -100, max: 100, step: 1, default: 0 },
  vignetteAmount: { min: -100, max: 100, step: 1, default: 0 },
  vignetteMidpoint: { min: 0, max: 100, step: 1, default: 50 },
  vignetteFeather: { min: 0, max: 100, step: 1, default: 50 },
  vignetteRoundness: { min: -100, max: 100, step: 1, default: 0 },
  grainAmount: { min: 0, max: 100, step: 1, default: 0 },
  grainSize: { min: 0, max: 100, step: 1, default: 25 },
  grainRoughness: { min: 0, max: 100, step: 1, default: 50 },
  parametricHighlights: { min: -100, max: 100, step: 1, default: 0 },
  parametricLights: { min: -100, max: 100, step: 1, default: 0 },
  parametricDarks: { min: -100, max: 100, step: 1, default: 0 },
  parametricShadows: { min: -100, max: 100, step: 1, default: 0 },
  hslHueRed: { min: -100, max: 100, step: 1, default: 0 },
  hslHueOrange: { min: -100, max: 100, step: 1, default: 0 },
  hslHueYellow: { min: -100, max: 100, step: 1, default: 0 },
  hslHueGreen: { min: -100, max: 100, step: 1, default: 0 },
  hslHueAqua: { min: -100, max: 100, step: 1, default: 0 },
  hslHueBlue: { min: -100, max: 100, step: 1, default: 0 },
  hslHuePurple: { min: -100, max: 100, step: 1, default: 0 },
  hslHueMagenta: { min: -100, max: 100, step: 1, default: 0 },
  hslSatRed: { min: -100, max: 100, step: 1, default: 0 },
  hslSatOrange: { min: -100, max: 100, step: 1, default: 0 },
  hslSatYellow: { min: -100, max: 100, step: 1, default: 0 },
  hslSatGreen: { min: -100, max: 100, step: 1, default: 0 },
  hslSatAqua: { min: -100, max: 100, step: 1, default: 0 },
  hslSatBlue: { min: -100, max: 100, step: 1, default: 0 },
  hslSatPurple: { min: -100, max: 100, step: 1, default: 0 },
  hslSatMagenta: { min: -100, max: 100, step: 1, default: 0 },
  hslLumRed: { min: -100, max: 100, step: 1, default: 0 },
  hslLumOrange: { min: -100, max: 100, step: 1, default: 0 },
  hslLumYellow: { min: -100, max: 100, step: 1, default: 0 },
  hslLumGreen: { min: -100, max: 100, step: 1, default: 0 },
  hslLumAqua: { min: -100, max: 100, step: 1, default: 0 },
  hslLumBlue: { min: -100, max: 100, step: 1, default: 0 },
  hslLumPurple: { min: -100, max: 100, step: 1, default: 0 },
  hslLumMagenta: { min: -100, max: 100, step: 1, default: 0 },
  gradeShadowHue: { min: 0, max: 360, step: 1, default: 0 },
  gradeShadowSat: { min: 0, max: 100, step: 1, default: 0 },
  gradeShadowLum: { min: -100, max: 100, step: 1, default: 0 },
  gradeMidHue: { min: 0, max: 360, step: 1, default: 0 },
  gradeMidSat: { min: 0, max: 100, step: 1, default: 0 },
  gradeMidLum: { min: -100, max: 100, step: 1, default: 0 },
  gradeHighHue: { min: 0, max: 360, step: 1, default: 0 },
  gradeHighSat: { min: 0, max: 100, step: 1, default: 0 },
  gradeHighLum: { min: -100, max: 100, step: 1, default: 0 },
  // Grading model: 0=Perceptual, 1=Classic, 2=Light. Enum-as-scalar; not a slider.
  gradingModel: { min: 0, max: 2, step: 1, default: 0 },
  // Look is an enum-as-scalar (LOOK_* in edits/looks.ts); not shown as a slider.
  look: { min: 0, max: 1, step: 1, default: 0 },
  // Demosaic algorithm: enum-as-scalar; not a slider.
  demosaicQual: { min: 0, max: 12, step: 1, default: 3 },
  // B&W treatment: 0=colour, 1=full B&W. Toggle-as-scalar; not a slider.
  bwAmount: { min: 0, max: 1, step: 1, default: 0 },
  // Lens corrections (#46)
  lensDistortion: { min: -100, max: 100, step: 1, default: 0 },
  lensVignetteAmount: { min: -100, max: 100, step: 1, default: 0 },
  caRed: { min: -100, max: 100, step: 1, default: 0 },
  caBlue: { min: -100, max: 100, step: 1, default: 0 },
  // Calibration (#83)
  calShadowTint: { min: -100, max: 100, step: 1, default: 0 },
  calRedHue: { min: -100, max: 100, step: 1, default: 0 },
  calRedSat: { min: -100, max: 100, step: 1, default: 0 },
  calGreenHue: { min: -100, max: 100, step: 1, default: 0 },
  calGreenSat: { min: -100, max: 100, step: 1, default: 0 },
  calBlueHue: { min: -100, max: 100, step: 1, default: 0 },
  calBlueSat: { min: -100, max: 100, step: 1, default: 0 },
  // Transform / perspective (#81)
  perspV: { min: -100, max: 100, step: 1, default: 0 },
  perspH: { min: -100, max: 100, step: 1, default: 0 },
  perspRotate: { min: -45, max: 45, step: 0.1, default: 0 },
  perspAspect: { min: -100, max: 100, step: 1, default: 0 },
  perspScale: { min: -50, max: 50, step: 1, default: 0 },
  perspX: { min: -100, max: 100, step: 1, default: 0 },
  perspY: { min: -100, max: 100, step: 1, default: 0 },
  // B&W Mix (#115)
  bwMixRed: { min: -100, max: 100, step: 1, default: 0 },
  bwMixOrange: { min: -100, max: 100, step: 1, default: 0 },
  bwMixYellow: { min: -100, max: 100, step: 1, default: 0 },
  bwMixGreen: { min: -100, max: 100, step: 1, default: 0 },
  bwMixAqua: { min: -100, max: 100, step: 1, default: 0 },
  bwMixBlue: { min: -100, max: 100, step: 1, default: 0 },
  bwMixPurple: { min: -100, max: 100, step: 1, default: 0 },
  bwMixMagenta: { min: -100, max: 100, step: 1, default: 0 },
  // Defringe (#132)
  defringePurpleAmount: { min: 0, max: 100, step: 1, default: 0 },
  defringeGreenAmount: { min: 0, max: 100, step: 1, default: 0 },
};

/** Panel layout: which fields appear, in which section, with what labels. */
export const EDIT_GROUPS: readonly EditGroup[] = [
  {
    id: 'whiteBalance',
    label: 'White balance',
    fields: [
      { key: 'temperature', label: 'Temperature', format: signed(0) },
      { key: 'tint', label: 'Tint', format: signed(0) },
    ],
  },
  {
    id: 'tone',
    label: 'Tone',
    fields: [
      { key: 'exposure', label: 'Exposure', format: signed(2) },
      { key: 'contrast', label: 'Contrast', format: signed(0) },
      { key: 'highlights', label: 'Highlights', format: signed(0) },
      { key: 'shadows', label: 'Shadows', format: signed(0) },
      { key: 'whites', label: 'Whites', format: signed(0) },
      { key: 'blacks', label: 'Blacks', format: signed(0) },
    ],
  },
  {
    id: 'parametricCurve',
    label: 'Parametric curve',
    fields: [
      { key: 'parametricHighlights', label: 'Highlights', format: signed(0) },
      { key: 'parametricLights', label: 'Lights', format: signed(0) },
      { key: 'parametricDarks', label: 'Darks', format: signed(0) },
      { key: 'parametricShadows', label: 'Shadows', format: signed(0) },
    ],
  },
  {
    id: 'presence',
    label: 'Presence',
    fields: [
      { key: 'texture', label: 'Texture', format: signed(0) },
      { key: 'clarity', label: 'Clarity', format: signed(0) },
      { key: 'dehaze', label: 'Dehaze', format: signed(0) },
      { key: 'vibrance', label: 'Vibrance', format: signed(0) },
      { key: 'saturation', label: 'Saturation', format: signed(0) },
    ],
  },
  {
    id: 'hslHue',
    label: 'HSL — Hue',
    fields: [
      { key: 'hslHueRed', label: 'Red', format: signed(0) },
      { key: 'hslHueOrange', label: 'Orange', format: signed(0) },
      { key: 'hslHueYellow', label: 'Yellow', format: signed(0) },
      { key: 'hslHueGreen', label: 'Green', format: signed(0) },
      { key: 'hslHueAqua', label: 'Aqua', format: signed(0) },
      { key: 'hslHueBlue', label: 'Blue', format: signed(0) },
      { key: 'hslHuePurple', label: 'Purple', format: signed(0) },
      { key: 'hslHueMagenta', label: 'Magenta', format: signed(0) },
    ],
  },
  {
    id: 'hslSat',
    label: 'HSL — Saturation',
    fields: [
      { key: 'hslSatRed', label: 'Red', format: signed(0) },
      { key: 'hslSatOrange', label: 'Orange', format: signed(0) },
      { key: 'hslSatYellow', label: 'Yellow', format: signed(0) },
      { key: 'hslSatGreen', label: 'Green', format: signed(0) },
      { key: 'hslSatAqua', label: 'Aqua', format: signed(0) },
      { key: 'hslSatBlue', label: 'Blue', format: signed(0) },
      { key: 'hslSatPurple', label: 'Purple', format: signed(0) },
      { key: 'hslSatMagenta', label: 'Magenta', format: signed(0) },
    ],
  },
  {
    id: 'hslLum',
    label: 'HSL — Luminance',
    fields: [
      { key: 'hslLumRed', label: 'Red', format: signed(0) },
      { key: 'hslLumOrange', label: 'Orange', format: signed(0) },
      { key: 'hslLumYellow', label: 'Yellow', format: signed(0) },
      { key: 'hslLumGreen', label: 'Green', format: signed(0) },
      { key: 'hslLumAqua', label: 'Aqua', format: signed(0) },
      { key: 'hslLumBlue', label: 'Blue', format: signed(0) },
      { key: 'hslLumPurple', label: 'Purple', format: signed(0) },
      { key: 'hslLumMagenta', label: 'Magenta', format: signed(0) },
    ],
  },
  {
    id: 'gradingModel',
    label: 'Grading — Model',
    fields: [],
  },
  {
    id: 'gradeShadows',
    label: 'Grading — Shadows',
    fields: [
      { key: 'gradeShadowHue', label: 'Hue', format: (v) => `${v}` },
      { key: 'gradeShadowSat', label: 'Saturation', format: (v) => `${v}` },
      { key: 'gradeShadowLum', label: 'Luminance', format: signed(0) },
    ],
  },
  {
    id: 'gradeMidtones',
    label: 'Grading — Midtones',
    fields: [
      { key: 'gradeMidHue', label: 'Hue', format: (v) => `${v}` },
      { key: 'gradeMidSat', label: 'Saturation', format: (v) => `${v}` },
      { key: 'gradeMidLum', label: 'Luminance', format: signed(0) },
    ],
  },
  {
    id: 'gradeHighlights',
    label: 'Grading — Highlights',
    fields: [
      { key: 'gradeHighHue', label: 'Hue', format: (v) => `${v}` },
      { key: 'gradeHighSat', label: 'Saturation', format: (v) => `${v}` },
      { key: 'gradeHighLum', label: 'Luminance', format: signed(0) },
    ],
  },
  {
    id: 'detail',
    label: 'Detail',
    fields: [
      { key: 'sharpness', label: 'Sharpening', format: (v) => `${v}` },
      { key: 'noiseReduction', label: 'Noise reduction', format: (v) => `${v}` },
    ],
  },
  {
    id: 'effects',
    label: 'Effects',
    fields: [
      { key: 'vignetteAmount', label: 'Vignette', format: signed(0) },
      { key: 'vignetteMidpoint', label: 'Midpoint', format: (v) => `${v}` },
      { key: 'vignetteFeather', label: 'Feather', format: (v) => `${v}` },
      { key: 'vignetteRoundness', label: 'Roundness', format: signed(0) },
    ],
  },
  {
    id: 'grain',
    label: 'Grain',
    fields: [
      { key: 'grainAmount', label: 'Amount', format: (v) => `${v}` },
      { key: 'grainSize', label: 'Size', format: (v) => `${v}` },
      { key: 'grainRoughness', label: 'Roughness', format: (v) => `${v}` },
    ],
  },
  {
    id: 'lensCorrections',
    label: 'Lens corrections',
    fields: [
      { key: 'lensDistortion', label: 'Distortion', format: signed(0) },
      { key: 'lensVignetteAmount', label: 'Vignetting', format: signed(0) },
      { key: 'caRed', label: 'CA Red/Cyan', format: signed(0) },
      { key: 'caBlue', label: 'CA Blue/Yellow', format: signed(0) },
      { key: 'defringePurpleAmount', label: 'Defringe Purple', format: signed(0) },
      { key: 'defringeGreenAmount', label: 'Defringe Green', format: signed(0) },
    ],
  },
  {
    id: 'bwMix',
    label: 'B&W Mix',
    fields: [
      { key: 'bwMixRed', label: 'Red', format: signed(0) },
      { key: 'bwMixOrange', label: 'Orange', format: signed(0) },
      { key: 'bwMixYellow', label: 'Yellow', format: signed(0) },
      { key: 'bwMixGreen', label: 'Green', format: signed(0) },
      { key: 'bwMixAqua', label: 'Aqua', format: signed(0) },
      { key: 'bwMixBlue', label: 'Blue', format: signed(0) },
      { key: 'bwMixPurple', label: 'Purple', format: signed(0) },
      { key: 'bwMixMagenta', label: 'Magenta', format: signed(0) },
    ],
  },
  {
    id: 'demosaicQual',
    label: 'RAW — Demosaic',
    fields: [],
  },
  {
    id: 'calibration',
    label: 'Calibration',
    fields: [
      { key: 'calShadowTint', label: 'Shadow Tint', format: signed(0) },
      { key: 'calRedHue', label: 'Red Hue', format: signed(0) },
      { key: 'calRedSat', label: 'Red Saturation', format: signed(0) },
      { key: 'calGreenHue', label: 'Green Hue', format: signed(0) },
      { key: 'calGreenSat', label: 'Green Saturation', format: signed(0) },
      { key: 'calBlueHue', label: 'Blue Hue', format: signed(0) },
      { key: 'calBlueSat', label: 'Blue Saturation', format: signed(0) },
    ],
  },
  {
    id: 'perspective',
    label: 'Perspective',
    fields: [
      { key: 'perspV', label: 'Vertical', format: signed(0) },
      { key: 'perspH', label: 'Horizontal', format: signed(0) },
      { key: 'perspRotate', label: 'Rotate', format: signed(1) },
      { key: 'perspAspect', label: 'Aspect', format: signed(0) },
      { key: 'perspScale', label: 'Scale', format: signed(0) },
      { key: 'perspX', label: 'X Offset', format: signed(0) },
      { key: 'perspY', label: 'Y Offset', format: signed(0) },
    ],
  },
];

/** Every field key. */
export const EDIT_KEYS = Object.keys(EDIT_RANGES) as EditKey[];

/** Clamps a value to its field's bounds; validation at the store boundary. */
export function clampToRange(key: EditKey, value: number): number {
  const { min, max } = EDIT_RANGES[key];
  return Math.min(max, Math.max(min, value));
}

/**
 * A fresh set of default edits.
 *
 * @param _isRaw Reserved: RAW files get non-zero detail defaults (sharpen, colour
 *   noise) once the Detail panel lands; the Basic fields here are 0 either way.
 */
export function createDefaultEdits(_isRaw: boolean): EditParams {
  const params = {} as EditParams;
  for (const key of EDIT_KEYS) params[key] = EDIT_RANGES[key].default;
  return params;
}
