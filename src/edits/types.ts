/**
 * The edit model: the parameters that describe how a photo is adjusted.
 *
 * Framework-free (ARCHITECTURE §1): no React, no store, no engine imports. This
 * is the shared vocabulary the panels, the store and the render passes agree on.
 *
 * Scope note: only the M2 Basic panel fields exist here (white balance, tone,
 * presence). Later milestones extend `EditParams` with detail, effects, tone
 * curve, HSL, grading, geometry and look — each with its own ranges entry and
 * panel. Serialization fills any gap on load via `{ ...createDefaultEdits(), ... }`
 * (ARCHITECTURE §7), so growing this type needs no migration.
 */

/** Every adjustable scalar the current pipeline understands. */
export interface EditParams {
  /** White balance: normalised blue↔yellow, 0 = as-shot. */
  temperature: number;
  /** White balance: green↔magenta. */
  tint: number;
  /** Exposure in stops (EV). */
  exposure: number;
  /** Sigmoid contrast about 0.18 linear grey. */
  contrast: number;
  /** Guide-weighted upper tones. */
  highlights: number;
  /** Guide-weighted lower tones. */
  shadows: number;
  /** Soft-knee remap of the top of the range. */
  whites: number;
  /** Soft-knee remap of the bottom of the range. */
  blacks: number;
  /** Fine-detail unsharp mask. */
  texture: number;
  /** Large-radius, midtone-weighted local contrast. */
  clarity: number;
  /** Dark-channel-prior haze removal. */
  dehaze: number;
  /** Luminance-edge unsharp mask (0 = none). */
  sharpness: number;
  /** Edge-preserving luminance/colour noise reduction (0 = none). */
  noiseReduction: number;
  /** Saturation weighted toward less-saturated pixels, protecting skin. */
  vibrance: number;
  /** Global saturation. */
  saturation: number;
  /** Vignette strength: negative darkens the edges, positive lightens them. */
  vignetteAmount: number;
  /** Radius where the vignette falloff is centred (0 = tight, 100 = wide). */
  vignetteMidpoint: number;
  /** Softness of the vignette transition. */
  vignetteFeather: number;
  /** Shape of the vignette: negative is boxier, positive rounder. */
  vignetteRoundness: number;
  /** Film grain strength (0 = none). */
  grainAmount: number;
  /** Grain particle size. */
  grainSize: number;
  /** Grain contrast: higher is coarser/harsher. */
  grainRoughness: number;
  /** Parametric tone curve: brightest band. */
  parametricHighlights: number;
  /** Parametric tone curve: upper-midtones. */
  parametricLights: number;
  /** Parametric tone curve: lower-midtones. */
  parametricDarks: number;
  /** Parametric tone curve: darkest band. */
  parametricShadows: number;
  /** HSL hue shift per colour band (OKLCH, ADR-002), -100..100. */
  hslHueRed: number;
  hslHueOrange: number;
  hslHueYellow: number;
  hslHueGreen: number;
  hslHueAqua: number;
  hslHueBlue: number;
  hslHuePurple: number;
  hslHueMagenta: number;
  /** HSL saturation per colour band, -100..100. */
  hslSatRed: number;
  hslSatOrange: number;
  hslSatYellow: number;
  hslSatGreen: number;
  hslSatAqua: number;
  hslSatBlue: number;
  hslSatPurple: number;
  hslSatMagenta: number;
  /** HSL luminance per colour band, -100..100. */
  hslLumRed: number;
  hslLumOrange: number;
  hslLumYellow: number;
  hslLumGreen: number;
  hslLumAqua: number;
  hslLumBlue: number;
  hslLumPurple: number;
  hslLumMagenta: number;
  /** Colour grading (OKLCH, ADR-002): shadows region. Hue 0..360, sat 0..100, lum -100..100. */
  gradeShadowHue: number;
  gradeShadowSat: number;
  gradeShadowLum: number;
  /** Colour grading: midtones region. */
  gradeMidHue: number;
  gradeMidSat: number;
  gradeMidLum: number;
  /** Colour grading: highlights region. */
  gradeHighHue: number;
  gradeHighSat: number;
  gradeHighLum: number;
  /**
   * Colour-grading blend model. 0 = Perceptual (OKLCH hue/chroma, default),
   * 1 = Classic (lift/gamma/gain RGB offsets), 2 = Light (linear tinted light).
   */
  gradingModel: number;
  /** Final look / tone map. A LOOK_* id (see edits/looks.ts); 0 = Original. */
  look: number;
  /**
   * Demosaic algorithm passed to libraw-wasm `user_qual`.
   * 0 = linear, 3 = AHD (default), 11 = DHT, 12 = AAHD.
   * Only takes effect on re-decode of a RAW file.
   */
  demosaicQual: number;
  /**
   * Black & White treatment. 0 = colour (default), 1 = full B&W conversion.
   */
  bwAmount: number;
  /**
   * Lens distortion correction, signed like Lightroom's: positive straightens barrel (bulging)
   * lines, negative straightens pincushion ones. -100..100.
   */
  lensDistortion: number;
  /** Lens vignetting correction: positive removes dark corners. -100..100. */
  lensVignetteAmount: number;
  /** Chromatic aberration red/cyan fringe correction. -100..100. */
  caRed: number;
  /** Chromatic aberration blue/yellow fringe correction. -100..100. */
  caBlue: number;
  /** Calibration: shadow tint (green↔magenta), -100..100. */
  calShadowTint: number;
  /** Calibration: red primary hue shift, -100..100. */
  calRedHue: number;
  /** Calibration: red primary saturation, -100..100. */
  calRedSat: number;
  /** Calibration: green primary hue shift, -100..100. */
  calGreenHue: number;
  /** Calibration: green primary saturation, -100..100. */
  calGreenSat: number;
  /** Calibration: blue primary hue shift, -100..100. */
  calBlueHue: number;
  /** Calibration: blue primary saturation, -100..100. */
  calBlueSat: number;
  /** Transform — vertical keystone (perspective): -100..100. */
  perspV: number;
  /** Transform — horizontal keystone (perspective): -100..100. */
  perspH: number;
  /** Transform — fine rotation in degrees: -45..45. */
  perspRotate: number;
  /** Transform — aspect ratio vertical stretch: -100..100. */
  perspAspect: number;
  /** Transform — scale offset (0 = 100%): -50..50. */
  perspScale: number;
  /** Transform — horizontal offset: -100..100. */
  perspX: number;
  /** Transform — vertical offset: -100..100. */
  perspY: number;
  /** B&W Mix: how much the Red channel contributes to monochrome luminance, -100..100. */
  bwMixRed: number;
  /** B&W Mix: Orange channel contribution. */
  bwMixOrange: number;
  /** B&W Mix: Yellow channel contribution. */
  bwMixYellow: number;
  /** B&W Mix: Green channel contribution. */
  bwMixGreen: number;
  /** B&W Mix: Aqua channel contribution. */
  bwMixAqua: number;
  /** B&W Mix: Blue channel contribution. */
  bwMixBlue: number;
  /** B&W Mix: Purple channel contribution. */
  bwMixPurple: number;
  /** B&W Mix: Magenta channel contribution. */
  bwMixMagenta: number;
  /** Lens Corrections: purple fringe amount, 0..100. */
  defringePurpleAmount: number;
  /** Lens Corrections: green fringe amount, 0..100. */
  defringeGreenAmount: number;
}

/** A key naming one adjustable field. */
export type EditKey = keyof EditParams;
