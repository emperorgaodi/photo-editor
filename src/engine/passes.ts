/**
 * The engine's built-in passes, compiled on first use, once per context, and shared.
 *
 * Adjustment passes (exposure, tone, colour…) are added here as M2+ lands.
 */
import { Pass } from '@/engine/pass';
import type { RenderTarget } from '@/engine/renderTarget';
import { SHADERS } from '@/engine/shaders';

/** One quantisation step of an 8-bit channel. */
export const EIGHT_BIT_STEP = 1 / 255;

export interface StandardPasses {
  /** Applies a 3×3 camera-to-working-space color matrix. Reads `u_matrix` (mat3, column-major). */
  readonly cameraMatrix: Pass;
  /** Copies its input unchanged. */
  readonly passthrough: Pass;
  /** sRGB-encoded → linear light. Runs once per photo. */
  readonly srgbToLinear: Pass;
  /** Linear light → sRGB-encoded, dithered for 8-bit outputs. The last pass of every render. */
  readonly linearToSrgb: Pass;
  /** Exposure (EV) then contrast, in linear light. Reads `u_exposure`, `u_contrast`. */
  readonly exposureContrast: Pass;
  /** Master tone curve via a 256-entry LUT. Reads `u_input`, `u_curveLut`. */
  readonly curve: Pass;
  /** Rec.709 luminance of a linear colour, for the highlights/shadows guide. */
  readonly luminance: Pass;
  /** One direction of a separable Gaussian blur on `.r`. Reads `u_dir`. */
  readonly blur: Pass;
  /** Highlights/shadows weighted by the blurred guide. Reads `u_guide`, `u_highlights`, `u_shadows`. */
  readonly toneHs: Pass;
  /** Local contrast (Clarity/Texture): unsharp on a blurred guide. Reads `u_guide`, `u_amount`. */
  readonly localContrast: Pass;
  /** Dark channel min(r,g,b), for the dehaze haze guide. */
  readonly minChannel: Pass;
  /** Dehaze (dark-channel prior): removes a veil estimated by `u_haze`. Reads `u_amount`. */
  readonly dehaze: Pass;
  /** Sharpening: luminance unsharp mask at pixel scale. Reads `u_texel`, `u_amount`. */
  readonly sharpen: Pass;
  /** Noise reduction: 3x3 bilateral filter. Reads `u_texel`, `u_amount`. */
  readonly noiseReduction: Pass;
  /** Per-band HSL in OKLCH. Reads `u_hue[8]`, `u_sat[8]`, `u_lum[8]`. */
  readonly hsl: Pass;
  /** Colour grading in OKLCH (shadows/mid/highlights). Reads `u_hue`, `u_sat`, `u_lum` (vec3 each). */
  readonly grading: Pass;
  /** AgX filmic look (final tone map before the display encode). No uniforms. */
  readonly agx: Pass;
  /** 3D `.cube` LUT look. Reads `u_lut` (sampler3D), `u_domainMin/Max`, `u_size`. */
  readonly lut3d: Pass;
  /** Linear mask coverage → all channels. Reads `u_p0`, `u_p1`. */
  readonly maskLinear: Pass;
  /** Radial mask coverage → all channels. Reads `u_center`, `u_radius`, `u_rotation`, `u_feather`. */
  readonly maskRadial: Pass;
  /** Luminance-range mask from the source luminance. Reads `u_range`, `u_feather`. */
  readonly maskLuminance: Pass;
  /** Colour-range mask from the source colour. Reads `u_color`, `u_tolerance`, `u_feather`. */
  readonly maskColorRange: Pass;
  /** Brush mask: rasterises soft dabs from `u_dabs`. Reads `u_dabCount`, `u_feather`. */
  readonly maskBrush: Pass;
  /** Subject/sky mask: samples the (geometry-aligned) coverage texture `u_coverage` (.r). */
  readonly maskAi: Pass;
  /** Depth-range mask from the depth texture `u_depth` (.r). Reads `u_range`, `u_feather`. */
  readonly maskDepth: Pass;
  /** Retouch heal/clone: patches a disc with source pixels. Reads `u_dst`, `u_src`, etc. */
  readonly retouch: Pass;
  /** Red-eye correction: desaturates/darkens the red channel in a circular disc. */
  readonly redEye: Pass;
  /** Composites `u_input` (adjusted) over `u_base` by `u_mask`. Reads `u_invert`. */
  readonly mixMask: Pass;
  /** Folds a mask component into a composite coverage. Reads `u_subtract`. */
  readonly maskCombine: Pass;
  /** Moves the edge of an already-blurred coverage (Edge slider). Reads `u_edge`. */
  readonly maskRefine: Pass;
  /** Lens corrections: distortion, vignetting, CA. Reads `u_distortion`, `u_lensVignette`, `u_caRed`, `u_caBlue`. */
  readonly lensCorrection: Pass;
  /** Removes purple/green colour along strong edges. Reads `u_texel`, `u_purple`, `u_green`. */
  readonly defringe: Pass;
  /** White balance + exposure + contrast merged into one pass (#52). Reads `u_temperature`, `u_tint`, `u_exposure`, `u_contrast`. */
  readonly wbExposureContrast: Pass;
  /** White balance in linear light. Reads `u_temperature`, `u_tint`. */
  readonly whiteBalance: Pass;
  /** Whites/blacks soft-knee remap. Reads `u_whites`, `u_blacks`. */
  readonly whitesBlacks: Pass;
  /** Vibrance/saturation in linear light. Reads `u_vibrance`, `u_saturation`. */
  readonly vibranceSaturation: Pass;
  /** Vignette (effects slot). Reads `u_amount`, `u_midpoint`, `u_feather`, `u_roundness`. */
  readonly vignette: Pass;
  /** Film grain (effects slot, after vignette). Reads `u_amount`, `u_size`, `u_roughness`. */
  readonly grain: Pass;
  /** Geometry (pass 0): crop/rotate/flip UV remap. Reads `u_crop`, `u_rotate90`, `u_flipH`, `u_flipV`. */
  readonly geometry: Pass;
  /** Perspective transform (#81): keystone, rotation, aspect, scale, offset. */
  readonly perspective: Pass;
  /** Before/after split encode: samples `u_input` (after) and `u_before` by `u_split`. */
  readonly splitOutput: Pass;
  /** Camera Calibration: shadow tint + per-primary (R/G/B) hue/sat in OKLCH. */
  readonly calibration: Pass;
  /** Frees every program. */
  dispose(): void;
}

/** Every pass's debug name and fragment shader. */
const PASS_SOURCES: Record<Exclude<keyof StandardPasses, 'dispose'>, readonly [string, string]> = {
  cameraMatrix: ['camera-matrix', SHADERS.cameraMatrixFrag],
  passthrough: ['passthrough', SHADERS.passthroughFrag],
  srgbToLinear: ['srgb-to-linear', SHADERS.srgbToLinearFrag],
  linearToSrgb: ['linear-to-srgb', SHADERS.linearToSrgbFrag],
  exposureContrast: ['exposure-contrast', SHADERS.exposureContrastFrag],
  curve: ['curve', SHADERS.curveFrag],
  luminance: ['luminance', SHADERS.luminanceFrag],
  blur: ['blur', SHADERS.blurFrag],
  toneHs: ['tone-hs', SHADERS.toneHsFrag],
  localContrast: ['local-contrast', SHADERS.localContrastFrag],
  minChannel: ['min-channel', SHADERS.minChannelFrag],
  dehaze: ['dehaze', SHADERS.dehazeFrag],
  sharpen: ['sharpen', SHADERS.sharpenFrag],
  noiseReduction: ['noise-reduction', SHADERS.noiseReductionFrag],
  hsl: ['hsl', SHADERS.hslFrag],
  grading: ['grading', SHADERS.gradingFrag],
  agx: ['agx', SHADERS.agxFrag],
  lut3d: ['lut3d', SHADERS.lut3dFrag],
  maskLinear: ['mask-linear', SHADERS.maskLinearFrag],
  maskRadial: ['mask-radial', SHADERS.maskRadialFrag],
  maskLuminance: ['mask-luminance', SHADERS.maskLuminanceFrag],
  maskColorRange: ['mask-color-range', SHADERS.maskColorRangeFrag],
  maskBrush: ['mask-brush', SHADERS.maskBrushFrag],
  maskAi: ['mask-ai', SHADERS.maskAiFrag],
  maskDepth: ['mask-depth', SHADERS.maskDepthFrag],
  retouch: ['retouch', SHADERS.retouchFrag],
  redEye: ['red-eye', SHADERS.redEyeFrag],
  mixMask: ['mix-mask', SHADERS.mixMaskFrag],
  maskCombine: ['mask-combine', SHADERS.maskCombineFrag],
  maskRefine: ['mask-refine', SHADERS.maskRefineFrag],
  lensCorrection: ['lens-correction', SHADERS.lensCorrectionFrag],
  defringe: ['defringe', SHADERS.defringeFrag],
  wbExposureContrast: ['wb-exposure-contrast', SHADERS.wbExposureContrastFrag],
  whiteBalance: ['white-balance', SHADERS.whiteBalanceFrag],
  whitesBlacks: ['whites-blacks', SHADERS.whitesBlacksFrag],
  vibranceSaturation: ['vibrance-saturation', SHADERS.vibranceSaturationFrag],
  vignette: ['vignette', SHADERS.vignetteFrag],
  grain: ['grain', SHADERS.grainFrag],
  geometry: ['geometry', SHADERS.geometryFrag],
  perspective: ['perspective', SHADERS.perspectiveFrag],
  splitOutput: ['split-output', SHADERS.splitOutputFrag],
  calibration: ['calibration', SHADERS.calibrationFrag],
};

/**
 * The standard passes. Each compiles when first used: compiling all of them up
 * front held the app's first frame for seconds, for shaders most photos never need.
 * Reading a pass whose shader fails to compile throws {ShaderError}.
 */
export function createStandardPasses(gl: WebGL2RenderingContext): StandardPasses {
  const compiled = new Map<string, Pass>();
  const passes = {
    dispose: () => {
      compiled.forEach((pass) => pass.dispose());
      compiled.clear();
    },
  };
  for (const [key, [name, source]] of Object.entries(PASS_SOURCES)) {
    Object.defineProperty(passes, key, {
      enumerable: true,
      get: () => {
        const pass = compiled.get(key) ?? new Pass(gl, name, source);
        compiled.set(key, pass);
        return pass;
      },
    });
  }
  return passes as StandardPasses;
}

/**
 * Dither amplitude for `linearToSrgb` given where it draws: one 8-bit step when
 * the output quantises to 8 bits (the canvas, or an `rgba8` target), none for float.
 */
export function ditherAmountFor(output: RenderTarget | null): number {
  return output === null || output.format === 'rgba8' ? EIGHT_BIT_STEP : 0;
}
