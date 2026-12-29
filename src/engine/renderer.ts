/**
 * Everything GPU-side behind the editor canvas: context, compiled passes, the
 * cached linear photo and the pipeline — rebuilt if the browser takes the GPU
 * context away (ARCHITECTURE §10).
 *
 * Framework-free. The app decides *when* to render; this decides *how*.
 */
import {
  defaultChannelCurves,
  isIdentityChannelCurves,
  isIdentityParametric,
  type ChannelCurves,
  type ParametricCurve,
} from '@/edits/curve';
import type { AnalysisKind, AnalysisMap } from '@/edits/analysis';
import type { CubeLut } from '@/edits/cubeLut';
import { isIdentityGeometry, outputSize, type Geometry } from '@/edits/geometry';
import { LOOK_AGX } from '@/edits/looks';
import {
  brushDabTexels,
  MAX_BRUSH_DABS,
  type LocalAdjustment,
  type Mask,
  type MaskRefine,
} from '@/edits/mask';
import type { RedEyeSpot } from '@/edits/redEye';
import type { RetouchSpot } from '@/edits/retouch';
import { createTexture } from '@/engine/texture';
import type { EditParams } from '@/edits/types';
import { AnalysisMaps } from '@/engine/analysisMaps';
import { CurveLut } from '@/engine/curveLut';
import { Lut3d } from '@/engine/lut3d';
import { COARSE_SPACING, FINE_SPACING, GuideTexture } from '@/engine/guideTexture';
import { createGlContext, type GlCapabilities, type GlContext } from '@/engine/glContext';
import { LinearSourceCache } from '@/engine/linearSource';
import {
  createStandardPasses,
  ditherAmountFor,
  EIGHT_BIT_STEP,
  type StandardPasses,
} from '@/engine/passes';
import type { Uniforms } from '@/engine/pass';
import { Pipeline } from '@/engine/pipeline';
import type { PassStep } from '@/engine/pipeline';
import {
  createRenderTarget,
  deleteRenderTarget,
  readRgba8,
  type RenderTarget,
} from '@/engine/renderTarget';
import { uvTransform, type Size, type View } from '@/engine/view';

/** An sRGB-encoded colour, each channel 0..1. */
export type Rgb = readonly [number, number, number];

/** Longest edge of the histogram sample. Small enough to bin in well under a frame. */
const HISTOGRAM_MAX_EDGE = 256;

/** Optional per-frame render settings. */
export interface RenderOptions {
  /** Paint blown highlights red and crushed shadows blue. */
  showClipping?: boolean;
  /** Soft proofing: highlight out-of-sRGB-gamut pixels in yellow-green. */
  gamutWarn?: boolean;
  /** Adjustments to apply. Omitted or default values render the untouched photo. */
  edits?: EditParams;
  /** Tone curve (master + per-channel). Omitted or all-identity skips the curve pass. */
  curve?: ChannelCurves;
  /** Crop/rotate/flip. Omitted or identity renders the whole frame. */
  geometry?: Geometry;
  /** A loaded 3D `.cube` LUT to apply as a look. Omitted applies none. */
  lut?: CubeLut | null;
  /** Local (masked) adjustments, applied in order after the global chain. */
  locals?: readonly LocalAdjustment[];
  /** Retouch spots (heal/clone), applied to the image before every tonal pass. */
  retouch?: readonly RetouchSpot[];
  /** Red-eye correction spots, applied after retouch and before tonal passes. */
  redEye?: readonly RedEyeSpot[];
  /**
   * Before/after split at this screen fraction (0..1): left shows the original,
   * right shows the edit. Omitted renders normally.
   */
  split?: number;
  /**
   * 3×3 camera-to-working-space color matrix (column-major, Float32Array(9)).
   * Applies the `cameraMatrix` pass before other adjustments. Omitted skips the pass.
   */
  cameraMatrix?: Float32Array;
  /**
   * 'proxy': work at no more than half the photo's resolution, for responsive slider
   * feedback. 'full' (default): work at the resolution the view shows.
   */
  quality?: 'proxy' | 'full';
}

/**
 * The geometry pass (pass 0), or empty when `geometry` is absent or identity.
 * When present it samples the full-res source into the cropped/rotated output.
 */
function geometrySteps(passes: StandardPasses, geometry: Geometry | undefined): PassStep[] {
  if (!geometry || isIdentityGeometry(geometry)) return [];
  const { crop } = geometry;
  return [
    {
      pass: passes.geometry,
      uniforms: {
        u_crop: [crop.x, crop.y, crop.width, crop.height],
        u_rotate90: geometry.rotate90,
        u_flipH: geometry.flipH,
        u_flipV: geometry.flipV,
      },
    },
  ];
}

/**
 * Retouch passes (one per spot), run right after geometry so heal/clone patch the
 * displayed image before every tonal pass. Each reads the running result and
 * writes the patched result (ping-pong handles the read/write). Empty when there
 * are no spots.
 */
function retouchSteps(
  passes: StandardPasses,
  retouch: readonly RetouchSpot[] | undefined,
  output: Size,
): PassStep[] {
  if (!retouch || retouch.length === 0) return [];
  const aspect = output.width / output.height;
  return retouch.map((spot) => ({
    pass: passes.retouch,
    uniforms: {
      u_dst: [spot.dst.x, spot.dst.y],
      u_radius: spot.dst.r,
      u_src: [spot.src.x, spot.src.y],
      u_feather: spot.feather,
      u_opacity: spot.opacity,
      u_aspect: aspect,
      u_heal: spot.kind === 'heal',
    },
  }));
}

/** Red-eye correction passes (one per spot), run after retouch. */
function redEyeSteps(
  passes: StandardPasses,
  spots: readonly RedEyeSpot[] | undefined,
  output: Size,
): PassStep[] {
  if (!spots || spots.length === 0) return [];
  const aspect = output.width / output.height;
  return spots.map((spot) => ({
    pass: passes.redEye,
    uniforms: {
      u_center: [spot.x, spot.y],
      u_radius: spot.radius,
      u_darken: spot.darken,
      u_aspect: [aspect, 1.0],
    },
  }));
}

/** The displayed size after geometry: the source unless a crop or 90° turn applies. */
function displayedSize(image: Size, geometry: Geometry | undefined): Size {
  return geometry && !isIdentityGeometry(geometry) ? outputSize(image, geometry) : image;
}

/**
 * The linear-light adjustment passes for `edits`, in pipeline order, to run
 * before the display encode. Empty when there is nothing to apply, so an
 * unedited photo still renders in a single pass.
 */
function adjustmentSteps(
  passes: StandardPasses,
  edits: EditParams | undefined,
  curveStep: PassStep | null,
  toneHsStep: PassStep | null,
  presenceSteps: readonly PassStep[],
  detailSteps: readonly PassStep[],
  defringeStep: PassStep | null,
): PassStep[] {
  if (!edits) return curveStep ? [curveStep] : [];
  const steps: PassStep[] = [];
  // Perspective transform (#81): UV-remap before lens correction and tonal.
  if (
    edits.perspV !== 0 ||
    edits.perspH !== 0 ||
    edits.perspRotate !== 0 ||
    edits.perspAspect !== 0 ||
    edits.perspScale !== 0 ||
    edits.perspX !== 0 ||
    edits.perspY !== 0
  ) {
    steps.push({
      pass: passes.perspective,
      uniforms: {
        u_perspV: edits.perspV,
        u_perspH: edits.perspH,
        u_perspRotate: edits.perspRotate,
        u_perspAspect: edits.perspAspect,
        u_perspScale: edits.perspScale,
        u_perspX: edits.perspX,
        u_perspY: edits.perspY,
      },
    });
  }
  // Lens corrections: UV-remap before any tonal adjustments.
  if (
    edits.lensDistortion !== 0 ||
    edits.lensVignetteAmount !== 0 ||
    edits.caRed !== 0 ||
    edits.caBlue !== 0
  ) {
    steps.push({
      pass: passes.lensCorrection,
      uniforms: {
        u_distortion: edits.lensDistortion,
        u_lensVignette: edits.lensVignetteAmount,
        u_caRed: edits.caRed,
        u_caBlue: edits.caBlue,
      },
    });
  }
  // After the CA sliders, so it only has to remove the fringes they leave behind.
  if (defringeStep) steps.push(defringeStep);
  // White balance + exposure + contrast merged (#52): one texture read/write instead of two.
  if (edits.temperature !== 0 || edits.tint !== 0 || edits.exposure !== 0 || edits.contrast !== 0) {
    steps.push({
      pass: passes.wbExposureContrast,
      uniforms: {
        u_temperature: edits.temperature,
        u_tint: edits.tint,
        u_exposure: edits.exposure,
        u_contrast: edits.contrast,
      },
    });
  }
  // Highlights/shadows (guide-weighted) after exposure/contrast, before whites/blacks.
  if (toneHsStep) steps.push(toneHsStep);
  if (edits.whites !== 0 || edits.blacks !== 0) {
    steps.push({
      pass: passes.whitesBlacks,
      uniforms: { u_whites: edits.whites, u_blacks: edits.blacks },
    });
  }
  // Presence (clarity/texture) local contrast, after tone, before colour.
  steps.push(...presenceSteps);
  // Detail (noise reduction then sharpening), before colour adjustments.
  steps.push(...detailSteps);
  // B&W Mix lightens/darkens each colour band, so it must run before the greyscale conversion.
  const bwMixStep = bwMixStepFor(passes, edits);
  if (bwMixStep) steps.push(bwMixStep);
  if (edits.vibrance !== 0 || edits.saturation !== 0 || edits.bwAmount !== 0) {
    steps.push({
      pass: passes.vibranceSaturation,
      uniforms: {
        u_vibrance: edits.vibrance,
        u_saturation: edits.saturation,
        u_bw: edits.bwAmount,
      },
    });
  }
  // Calibration (per-primary R/G/B hue/sat + shadow tint) before HSL.
  const calStep = calibrationStepFor(passes, edits);
  if (calStep) steps.push(calStep);
  // Per-band HSL (OKLCH) after the global colour adjustments.
  const hslStep = hslStepFor(passes, edits);
  if (hslStep) steps.push(hslStep);
  // Colour grading (OKLCH) after HSL.
  const gradingStep = gradingStepFor(passes, edits);
  if (gradingStep) steps.push(gradingStep);
  // Tone curve after the Basic adjustments, before effects.
  if (curveStep) steps.push(curveStep);
  // Effects last, just before the display encode.
  if (edits.vignetteAmount !== 0) {
    steps.push({
      pass: passes.vignette,
      uniforms: {
        u_amount: edits.vignetteAmount,
        u_midpoint: edits.vignetteMidpoint,
        u_feather: edits.vignetteFeather,
        u_roundness: edits.vignetteRoundness,
      },
    });
  }
  if (edits.grainAmount !== 0) {
    steps.push({
      pass: passes.grain,
      uniforms: {
        u_amount: edits.grainAmount,
        u_size: edits.grainSize,
        u_roughness: edits.grainRoughness,
      },
    });
  }
  // Look (final tone map) last, just before the display encode.
  if (edits.look === LOOK_AGX) steps.push({ pass: passes.agx });
  return steps;
}

/** Largest size keeping `size`'s aspect ratio whose sides fit within `maxSide`. */
function fitWithin(size: Size, maxSide: number): Size {
  const scale = Math.min(1, maxSide / size.width, maxSide / size.height);
  return {
    width: Math.max(1, Math.floor(size.width * scale)),
    height: Math.max(1, Math.floor(size.height * scale)),
  };
}

export interface RendererCallbacks {
  /** The GPU context was lost; drawing is paused until it is restored. */
  onContextLost?: () => void;
  /** The context is back but empty: call `setImage` again to show the photo. */
  onContextRestored?: () => void;
  /** The context came back but resources could not be recreated. */
  onRestoreFailed?: (error: unknown) => void;
}

interface GpuResources {
  context: GlContext;
  passes: StandardPasses;
  source: LinearSourceCache;
  /** Draws the on-screen preview only; its working targets double as the cached frame. */
  pipeline: Pipeline;
  /** Histogram, analysis and export renders, whose sizes differ from the preview's. */
  offscreen: Pipeline;
  curveLut: CurveLut;
  lut3d: Lut3d;
  guide: GuideTexture;
  fineGuide: GuideTexture;
  hazeGuide: GuideTexture;
  /** Per-photo subject/sky/depth maps for image-driven masks. */
  analysis: AnalysisMaps;
}

function createResources(canvas: HTMLCanvasElement): GpuResources {
  const context = createGlContext(canvas);
  const passes = createStandardPasses(context.gl);
  return {
    context,
    passes,
    source: new LinearSourceCache(context, passes),
    pipeline: new Pipeline(context),
    offscreen: new Pipeline(context),
    curveLut: new CurveLut(context.gl),
    lut3d: new Lut3d(context.gl),
    guide: new GuideTexture(context, passes),
    fineGuide: new GuideTexture(context, passes, FINE_SPACING),
    hazeGuide: new GuideTexture(context, passes, COARSE_SPACING, 'minChannel'),
    analysis: new AnalysisMaps(context),
  };
}

/**
 * The tone-curve pass step for `curve`, or `null` when there is no curve or it is
 * identity (so headroom above 1.0 is preserved when the curve is unused). Uploads
 * the LUT only when the points change.
 */
function curveStepFor(
  resources: GpuResources,
  curve: ChannelCurves | undefined,
  edits: EditParams | undefined,
): PassStep | null {
  const parametric: ParametricCurve = {
    highlights: edits?.parametricHighlights ?? 0,
    lights: edits?.parametricLights ?? 0,
    darks: edits?.parametricDarks ?? 0,
    shadows: edits?.parametricShadows ?? 0,
  };
  const curves = curve ?? defaultChannelCurves();
  const noCurve = curve === undefined || isIdentityChannelCurves(curve);
  if (noCurve && isIdentityParametric(parametric)) return null;
  return {
    pass: resources.passes.curve,
    extraTextures: [
      { name: 'u_curveLut', texture: resources.curveLut.ensure(curves, parametric), unit: 1 },
    ],
  };
}

/**
 * The highlights/shadows pass step for `edits`, or `null` when both are zero.
 * Builds (or reuses) the blurred-luminance guide, keyed by the source generation
 * and geometry so every render path samples the same guide.
 */
function toneHsStepFor(
  resources: GpuResources,
  edits: EditParams | undefined,
  geometry: Geometry | undefined,
  output: Size,
  source: Source,
): PassStep | null {
  if (!edits || (edits.highlights === 0 && edits.shadows === 0)) return null;
  const geometryStep = geometrySteps(resources.passes, geometry)[0] ?? null;
  const key = `${source.generation}:${JSON.stringify(geometry ?? null)}`;
  const guide = resources.guide.ensure(source, output, geometryStep, key);
  return {
    pass: resources.passes.toneHs,
    uniforms: { u_highlights: edits.highlights, u_shadows: edits.shadows },
    extraTextures: [{ name: 'u_guide', texture: guide, unit: 1 }],
  };
}

/**
 * The Clarity and Texture steps for `edits` (empty when both are zero). Both are
 * unsharp on a blurred guide: Clarity reuses the coarse highlights/shadows guide,
 * Texture uses a fine guide. The guides are cached per source + geometry.
 */
function presenceStepsFor(
  resources: GpuResources,
  edits: EditParams | undefined,
  geometry: Geometry | undefined,
  output: Size,
  source: Source,
): PassStep[] {
  if (!edits || (edits.clarity === 0 && edits.texture === 0 && edits.dehaze === 0)) return [];
  const geometryStep = geometrySteps(resources.passes, geometry)[0] ?? null;
  const key = `${source.generation}:${JSON.stringify(geometry ?? null)}`;
  const steps: PassStep[] = [];
  if (edits.dehaze !== 0) {
    const haze = resources.hazeGuide.ensure(source, output, geometryStep, key);
    steps.push({
      pass: resources.passes.dehaze,
      uniforms: { u_amount: edits.dehaze },
      extraTextures: [{ name: 'u_haze', texture: haze, unit: 1 }],
    });
  }
  if (edits.clarity !== 0) {
    const guide = resources.guide.ensure(source, output, geometryStep, key);
    steps.push({
      pass: resources.passes.localContrast,
      uniforms: { u_amount: edits.clarity },
      extraTextures: [{ name: 'u_guide', texture: guide, unit: 1 }],
    });
  }
  if (edits.texture !== 0) {
    const guide = resources.fineGuide.ensure(source, output, geometryStep, key);
    steps.push({
      pass: resources.passes.localContrast,
      uniforms: { u_amount: edits.texture },
      extraTextures: [{ name: 'u_guide', texture: guide, unit: 1 }],
    });
  }
  return steps;
}

/**
 * The Detail steps for `edits`: noise reduction then sharpening (empty when both
 * are zero). Both sample their own input at offsets of one *photo* pixel, whatever
 * size is being rendered, so a preview shows what the export will hold. Noise reduction runs first so
 * sharpening does not amplify the noise it would have removed.
 */
function detailStepsFor(
  passes: StandardPasses,
  edits: EditParams | undefined,
  output: Size,
): PassStep[] {
  if (!edits || (edits.sharpness === 0 && edits.noiseReduction === 0)) return [];
  const texel = [1 / output.width, 1 / output.height];
  const steps: PassStep[] = [];
  if (edits.noiseReduction !== 0) {
    steps.push({
      pass: passes.noiseReduction,
      uniforms: { u_texel: texel, u_amount: edits.noiseReduction },
    });
  }
  if (edits.sharpness !== 0) {
    steps.push({
      pass: passes.sharpen,
      uniforms: { u_texel: texel, u_amount: edits.sharpness },
    });
  }
  return steps;
}

/** The defringe step, or `null` when both sliders are zero. Works in photo pixels, like Detail. */
function defringeStepFor(
  passes: StandardPasses,
  edits: EditParams | undefined,
  output: Size,
): PassStep | null {
  if (!edits || (edits.defringePurpleAmount === 0 && edits.defringeGreenAmount === 0)) return null;
  return {
    pass: passes.defringe,
    uniforms: {
      u_texel: [1 / output.width, 1 / output.height],
      u_purple: edits.defringePurpleAmount,
      u_green: edits.defringeGreenAmount,
    },
  };
}

/** Band order matching the CENTER array in hsl.frag (red → magenta). */
const HSL_BANDS = [
  'Red',
  'Orange',
  'Yellow',
  'Green',
  'Aqua',
  'Blue',
  'Purple',
  'Magenta',
] as const;

/**
 * The per-band HSL step (OKLCH, ADR-002), or `null` when every band's hue,
 * saturation and luminance is zero. Packs the 24 scalars into three 8-vectors in
 * the same band order the shader expects.
 */
function calibrationStepFor(
  passes: StandardPasses,
  edits: EditParams | undefined,
): PassStep | null {
  if (!edits) return null;
  const { calShadowTint, calRedHue, calRedSat, calGreenHue, calGreenSat, calBlueHue, calBlueSat } =
    edits;
  if (
    !calShadowTint &&
    !calRedHue &&
    !calRedSat &&
    !calGreenHue &&
    !calGreenSat &&
    !calBlueHue &&
    !calBlueSat
  )
    return null;
  return {
    pass: passes.calibration,
    uniforms: {
      u_shadowTint: calShadowTint,
      u_hue: [calRedHue, calGreenHue, calBlueHue],
      u_sat: [calRedSat, calGreenSat, calBlueSat],
    },
  };
}

function hslStepFor(passes: StandardPasses, edits: EditParams | undefined): PassStep | null {
  if (!edits) return null;
  const hue = HSL_BANDS.map((b) => edits[`hslHue${b}`]);
  const sat = HSL_BANDS.map((b) => edits[`hslSat${b}`]);
  const lum = HSL_BANDS.map((b) => edits[`hslLum${b}`]);
  const anyNonZero = [...hue, ...sat, ...lum].some((v) => v !== 0);
  if (!anyNonZero) return null;
  return { pass: passes.hsl, uniforms: { u_hue: hue, u_sat: sat, u_lum: lum } };
}

/**
 * The B&W Mix step, or `null` when the B&W treatment is off or every band is zero.
 * Each band's value is applied as HSL luminance (same law as the HSL Luminance
 * sliders) so a colour renders lighter or darker once converted to greyscale.
 */
function bwMixStepFor(passes: StandardPasses, edits: EditParams): PassStep | null {
  if (edits.bwAmount <= 0.5) return null;
  const lum = HSL_BANDS.map((b) => edits[`bwMix${b}`]);
  if (lum.every((v) => v === 0)) return null;
  const zeros = HSL_BANDS.map(() => 0);
  return { pass: passes.hsl, uniforms: { u_hue: zeros, u_sat: zeros, u_lum: lum } };
}

/**
 * The colour-grading step (OKLCH, ADR-002), or `null` when every region's tint
 * saturation and luminance is zero (a hue with no saturation does nothing). Packs
 * the nine scalars into three vec3s ordered shadows, midtones, highlights.
 */
function gradingStepFor(passes: StandardPasses, edits: EditParams | undefined): PassStep | null {
  if (!edits) return null;
  const active =
    edits.gradeShadowSat !== 0 ||
    edits.gradeMidSat !== 0 ||
    edits.gradeHighSat !== 0 ||
    edits.gradeShadowLum !== 0 ||
    edits.gradeMidLum !== 0 ||
    edits.gradeHighLum !== 0;
  if (!active) return null;
  return {
    pass: passes.grading,
    uniforms: {
      u_hue: [edits.gradeShadowHue, edits.gradeMidHue, edits.gradeHighHue],
      u_sat: [edits.gradeShadowSat, edits.gradeMidSat, edits.gradeHighSat],
      u_lum: [edits.gradeShadowLum, edits.gradeMidLum, edits.gradeHighLum],
      u_model: Math.round(edits.gradingModel ?? 0),
    },
  };
}

/**
 * The 3D-LUT look step for `lut`, or `null` when none is loaded. Uploads (or
 * reuses) the LUT's 3D texture and binds it to unit 1 as a `sampler3D`.
 */
function lut3dStepFor(resources: GpuResources, lut: CubeLut | null | undefined): PassStep[] {
  if (!lut) return [];
  const texture = resources.lut3d.ensure(lut);
  return [
    {
      pass: resources.passes.lut3d,
      uniforms: {
        u_domainMin: lut.domainMin,
        u_domainMax: lut.domainMax,
        u_size: lut.size,
      },
      extraTextures: [{ name: 'u_lut', texture, unit: 1, target: resources.context.gl.TEXTURE_3D }],
    },
  ];
}

/** The photo on the GPU, with the number of the upload it came from. */
interface Source {
  texture: WebGLTexture;
  width: number;
  height: number;
  generation: number;
}

/**
 * The full linear-light step list (geometry → adjustments → curve/detail → LUT) for
 * `options`, minus the display encode. Empty when nothing changes the photo.
 *
 * The only place the chain is assembled: preview, split, histogram and export all use
 * it, so an adjustment cannot be missing from one of them.
 *
 * @param displayed The photo's full size after geometry, not the size being rendered.
 */
function linearStepsFor(
  resources: GpuResources,
  source: Source,
  displayed: Size,
  options: RenderOptions,
): PassStep[] {
  const { passes } = resources;
  const { edits, geometry, cameraMatrix } = options;
  return [
    ...geometrySteps(passes, geometry),
    ...retouchSteps(passes, options.retouch, displayed),
    ...redEyeSteps(passes, options.redEye, displayed),
    ...(cameraMatrix ? [{ pass: passes.cameraMatrix, uniforms: { u_matrix: cameraMatrix } }] : []),
    ...adjustmentSteps(
      passes,
      edits,
      curveStepFor(resources, options.curve, edits),
      toneHsStepFor(resources, edits, geometry, displayed, source),
      presenceStepsFor(resources, edits, geometry, displayed, source),
      detailStepsFor(passes, edits, displayed),
      defringeStepFor(passes, edits, displayed),
    ),
    ...lut3dStepFor(resources, options.lut),
  ];
}

/** What an image-driven mask needs to line its analysis map up with the output. */
interface MaskView {
  geometry: Geometry | undefined;
  /** The photo's full size after geometry. */
  displayed: Size;
}

/** Renders a mask's coverage into `target` (all channels hold the 0..1 value). */
function renderMaskInto(
  resources: GpuResources,
  mask: Mask,
  dummyInput: WebGLTexture,
  target: RenderTarget,
  view: MaskView,
): void {
  if (mask.kind === 'linear') {
    resources.passes.maskLinear.run(dummyInput, target, {
      u_p0: [mask.p0.x, mask.p0.y],
      u_p1: [mask.p1.x, mask.p1.y],
    });
  } else if (mask.kind === 'radial') {
    resources.passes.maskRadial.run(dummyInput, target, {
      u_center: [mask.center.x, mask.center.y],
      u_radius: [mask.radiusX, mask.radiusY],
      u_rotation: mask.rotation,
      u_feather: mask.feather,
    });
  } else if (mask.kind === 'brush') {
    // Upload the dabs as a 1-row RGBA16F data texture, rasterise, then free it.
    // ponytail: re-uploads every frame (no cache) — same perf follow-up as the
    // other masks; a persistent per-mask texture is the upgrade if it stutters.
    const { gl } = resources.context;
    const { data, count } = brushDabTexels(mask);
    const dabTex = createTexture(gl, {
      width: MAX_BRUSH_DABS,
      height: 1,
      format: 'rgba16f',
      data,
      filter: 'nearest',
    });
    resources.passes.maskBrush.run(
      dummyInput,
      target,
      { u_dabCount: count, u_feather: mask.feather },
      [{ name: 'u_dabs', texture: dabTex, unit: 1 }],
    );
    gl.deleteTexture(dabTex);
  } else if (mask.kind === 'luminance') {
    // Reads the source luminance (`dummyInput` is the source here).
    resources.passes.maskLuminance.run(dummyInput, target, {
      u_range: [mask.range[0], mask.range[1]],
      u_feather: mask.feather,
    });
  } else if (mask.kind === 'subject' || mask.kind === 'sky' || mask.kind === 'depth') {
    // The map lives in source space; push it through the photo's geometry so it
    // lines up with the output (a loaded map is cached; no map = covers nothing).
    const geometryStep = geometrySteps(resources.passes, view.geometry)[0] ?? null;
    const map = resources.analysis.textureFor(
      mask.kind,
      { step: geometryStep, key: JSON.stringify(view.geometry ?? null) },
      view.displayed,
    );
    // Without a depth map the empty texture reads as "depth 0", which a wide range would
    // select: a missing map must cover nothing, so it takes the plain coverage path.
    if (mask.kind === 'depth' && resources.analysis.has('depth')) {
      resources.passes.maskDepth.run(
        dummyInput,
        target,
        { u_range: [mask.range[0], mask.range[1]], u_feather: mask.feather },
        [{ name: 'u_depth', texture: map, unit: 1 }],
      );
    } else {
      resources.passes.maskAi.run(dummyInput, target, {}, [
        { name: 'u_coverage', texture: map, unit: 1 },
      ]);
    }
  } else if (mask.kind === 'colorRange') {
    resources.passes.maskColorRange.run(dummyInput, target, {
      u_color: mask.color,
      u_tolerance: mask.tolerance,
      u_feather: mask.feather,
    });
  }
}

/** Whether a local's refinement changes anything (neutral = skip, which keeps output byte-identical). */
function isActiveRefine(refine: MaskRefine | undefined): refine is MaskRefine {
  return !!refine && (refine.feather !== 0 || refine.edge !== 0);
}

/**
 * Feather and Edge for one local's final coverage. Feather is a separable Gaussian
 * blur whose radius is a share of the photo's long edge (isotropic in pixels); Edge
 * then moves the 0.5 contour of that blur. A hard 0/1 mask has no gradient to move,
 * so Edge alone adds a small blur floor. Returns whichever scratch target holds the
 * result (never `coverage` itself, which belongs to the caller's mask chain).
 */
function refineCoverage(
  resources: GpuResources,
  coverage: RenderTarget,
  refine: MaskRefine,
  scratchA: RenderTarget,
  scratchB: RenderTarget,
): RenderTarget {
  const feather = Math.min(1, Math.max(0, refine.feather));
  const edge = Math.min(1, Math.max(-1, refine.edge));
  const share = feather * 0.01 + (edge !== 0 ? 0.002 : 0);
  const px = share * Math.max(coverage.width, coverage.height);
  resources.passes.blur.run(coverage.texture, scratchA, { u_dir: [px / coverage.width, 0] });
  resources.passes.blur.run(scratchA.texture, scratchB, { u_dir: [0, px / coverage.height] });
  if (edge === 0) return scratchB;
  resources.passes.maskRefine.run(scratchB.texture, scratchA, { u_edge: edge });
  return scratchA;
}

/** Whether `mask` selects by the photo's own colours. */
function readsPhoto({ kind }: Mask): boolean {
  return kind === 'luminance' || kind === 'colorRange';
}

/**
 * Renders the global chain into a linear target of size `output`, then composites each
 * local adjustment over it by its mask. Returns the target holding the result (the
 * caller releases it to `pipeline`). Locals apply only when global `edits` are present.
 *
 * @param displayed The photo's full size after geometry.
 */
function composeEdited(
  resources: GpuResources,
  pipeline: Pipeline,
  source: Source,
  output: Size,
  displayed: Size,
  options: RenderOptions,
): RenderTarget {
  const { passes } = resources;
  const locals = options.edits ? (options.locals ?? []) : [];
  const allocated: RenderTarget[] = [];
  const allocate = () => {
    const target = pipeline.acquire(output.width, output.height);
    allocated.push(target);
    return target;
  };
  const renderChain = (chain: RenderOptions, target: RenderTarget) => {
    const steps = linearStepsFor(resources, source, displayed, chain);
    pipeline.render({
      source: source.texture,
      ...output,
      output: target,
      // A pipeline needs at least one pass; an unedited base copies the source.
      steps: steps.length > 0 ? steps : [{ pass: passes.passthrough }],
    });
  };

  let current: RenderTarget | null = null;
  try {
    current = allocate();
    renderChain(options, current);
    if (locals.length === 0) return current;

    const adjusted = allocate();
    const maskRT = allocate();
    let scratch = allocate();
    const needsComposite = locals.some((local) => (local.components?.length ?? 0) > 0);
    const componentRT = needsComposite ? allocate() : null;
    const compositeRT = needsComposite ? allocate() : null;
    const needsRefine = locals.some((local) => isActiveRefine(local.refine));
    const refineA = needsRefine ? allocate() : null;
    const refineB = needsRefine ? allocate() : null;
    const maskView: MaskView = { geometry: options.geometry, displayed };

    // Range masks select by the photo's colours, so they need it cropped and turned
    // like the output; otherwise the mask lands on the wrong part of the picture.
    let photo = source.texture;
    const geometryStep = geometrySteps(passes, options.geometry)[0];
    const masks = locals.flatMap((l) => [l.mask, ...(l.components ?? []).map((c) => c.mask)]);
    if (geometryStep && masks.some(readsPhoto)) {
      const aligned = allocate();
      geometryStep.pass.run(source.texture, aligned, geometryStep.uniforms);
      photo = aligned.texture;
    }

    for (const local of locals) {
      renderChain({ ...options, edits: { ...options.edits!, ...local.params } }, adjusted);
      renderMaskInto(resources, local.mask, photo, maskRT, maskView);
      // Ping-pong between maskRT and compositeRT, folding in each component.
      let coverage = maskRT;
      let target = compositeRT;
      if (componentRT && target) {
        for (const component of local.components ?? []) {
          renderMaskInto(resources, component.mask, photo, componentRT, maskView);
          passes.maskCombine.run(
            coverage.texture,
            target,
            { u_subtract: component.mode === 'subtract' },
            [{ name: 'u_mask', texture: componentRT.texture, unit: 1 }],
          );
          [coverage, target] = [target, coverage];
        }
      }
      if (refineA && refineB && local.refine && isActiveRefine(local.refine)) {
        coverage = refineCoverage(resources, coverage, local.refine, refineA, refineB);
      }
      passes.mixMask.run(adjusted.texture, scratch, { u_invert: local.invert }, [
        { name: 'u_base', texture: current.texture, unit: 1 },
        { name: 'u_mask', texture: coverage.texture, unit: 2 },
      ]);
      [current, scratch] = [scratch, current];
    }
    return current;
  } catch (error) {
    current = null; // Nothing is returned, so free every target below.
    throw error;
  } finally {
    for (const target of allocated) if (target !== current) pipeline.release(target);
  }
}

/** The size to render the preview at, given the photo's `displayed` size. */
function previewSize(view: View, displayed: Size, quality: RenderOptions['quality']): Size {
  // Rendering more pixels than the screen shows is wasted: a 24 MP photo fitted to a
  // window is about 1.5 MP. While zooming, the size moves in powers of two so the GPU
  // textures are not reallocated on every wheel step.
  const shown = view.mode === 'fit' ? view.zoom : 2 ** Math.ceil(Math.log2(view.zoom));
  const scale = Math.min(quality === 'proxy' ? 0.5 : 1, shown);
  return {
    width: Math.max(1, Math.round(displayed.width * scale)),
    height: Math.max(1, Math.round(displayed.height * scale)),
  };
}

/** The last edited preview, kept so that moving the view re-runs only the final pass. */
interface CachedFrame {
  /** Everything the pixels depend on, compared by identity. */
  key: readonly unknown[];
  texture: WebGLTexture;
  /** Set when `texture` is its own target rather than a pipeline buffer. */
  owned: RenderTarget | null;
}

/** Whether `options` has any local adjustment to composite (needs global edits present). */
function hasLocals(options: RenderOptions): boolean {
  return !!options.edits && (options.locals?.length ?? 0) > 0;
}

function clearCanvas(gl: WebGL2RenderingContext, [red, green, blue]: Rgb): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.clearColor(red, green, blue, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

export class Renderer {
  private resources: GpuResources | null;
  private image: Size | null = null;
  private conversions = 0;
  private analysisVersion = 0;
  private frame: CachedFrame | null = null;

  /**
   * @param canvas The canvas to draw into. Its `width`/`height` are the drawing
   *   resolution and are managed by the caller.
   * @param callbacks Notified about GPU context loss and recovery.
   * @throws {WebGLUnavailableError} If WebGL2 is unavailable.
   * @throws {ShaderError} If a built-in shader fails to compile.
   */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: RendererCallbacks = {},
  ) {
    this.resources = createResources(canvas);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
    canvas.addEventListener('webglcontextrestored', this.handleContextRestored);
  }

  /** GPU capabilities, or `null` while the context is lost. */
  get capabilities(): GlCapabilities | null {
    return this.resources?.context.capabilities ?? null;
  }

  /** Size of the loaded photo in source pixels, or `null`. */
  get imageSize(): Size | null {
    return this.image;
  }

  /**
   * How many times a photo has been converted to linear light and uploaded.
   * Zooming and panning must never increase it.
   */
  get conversionCount(): number {
    return this.conversions;
  }

  /**
   * Loads a photo. Re-uploads only when `key` changes.
   *
   * @param key Identifies the image contents, e.g. a photo id.
   * @param bitmap Decoded sRGB pixels. Not closed here — the caller owns it.
   * @throws {Error} While the GPU context is lost; wait for `onContextRestored`.
   * @throws {TextureTooLargeError} If the bitmap exceeds the GPU's texture limit.
   */
  setImage(key: string, bitmap: ImageBitmap): void {
    const resources = this.requireResources();
    const previous = resources.source.current;
    if (resources.source.load(key, bitmap) !== previous) this.conversions += 1;
    this.image = { width: bitmap.width, height: bitmap.height };
  }

  /**
   * Loads a RAW-decoded 16-bit linear image, bypassing the sRGB→linear step.
   *
   * @param key    Identifies the image (e.g. photo id + decode fingerprint).
   * @param pixels Uint16Array RGB interleaved from `decodeRaw()`.
   * @throws {Error} While the GPU context is lost.
   * @throws {TextureTooLargeError} If the dimensions exceed the GPU's texture limit.
   */
  setRawImage(key: string, pixels: Uint16Array, width: number, height: number): void {
    const resources = this.requireResources();
    const previous = resources.source.current;
    if (resources.source.loadRaw(key, pixels, width, height) !== previous) this.conversions += 1;
    this.image = { width, height };
  }

  /** Unloads the photo and frees its GPU memory (including its analysis maps). */
  clearImage(): void {
    this.resources?.source.release();
    this.clearAnalysisMaps();
    this.dropFrame();
    this.resources?.pipeline.dispose();
    this.image = null;
  }

  /**
   * Gives the image-driven masks (subject / sky / depth) their per-photo map, or
   * removes it with `null`. Maps belong to the photo, not to one upload, so they
   * survive `setImage` being called again for the same photo (a fill patch
   * re-composite); call `clearAnalysisMaps` when switching photos. A lost GPU
   * context drops them, so set them again on `onContextRestored`.
   *
   * @throws {Error} If `map.data` is not `width * height` values, or the context is lost.
   */
  setAnalysisMap(kind: AnalysisKind, map: AnalysisMap | null): void {
    this.requireResources().analysis.set(kind, map);
    this.analysisVersion += 1;
  }

  /** Drops every analysis map (use when a different photo is opened). */
  clearAnalysisMaps(): void {
    this.resources?.analysis.clear();
    this.analysisVersion += 1;
  }

  /**
   * Draws the photo under `view`, or just the background if none is loaded.
   * Does nothing while the context is lost.
   *
   * @param view Zoom and position.
   * @param background Colour around the image, sRGB-encoded.
   * @param options Optional overlays such as clipping.
   */
  render(view: View, background: Rgb, options: RenderOptions = {}): void {
    const resources = this.resources;
    if (!resources || resources.context.gl.isContextLost()) return;

    const { gl } = resources.context;
    const source = this.currentSource();
    if (!source || !this.image) {
      clearCanvas(gl, background);
      return;
    }

    const displayed = displayedSize(this.image, options.geometry);
    const viewport = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
    const uniforms = {
      u_ditherAmount: ditherAmountFor(null),
      // Always the full size: the view's zoom is measured in photo pixels.
      u_uvTransform: uvTransform(view, viewport, displayed),
      u_background: background,
    };
    const output = previewSize(view, displayed, options.quality);
    const edited = this.editedTexture(resources, source, output, displayed, options);
    if (options.split != null) {
      this.drawSplit(resources, source, edited, output, options, {
        ...uniforms,
        u_split: options.split,
        u_viewportWidth: viewport.width,
      });
      return;
    }
    resources.source.withMinification(() =>
      resources.passes.linearToSrgb.run(edited, null, {
        ...uniforms,
        // Set every frame; uniforms persist per program (Pass), so leaving it
        // unset would let a previous clipping frame leak into later renders.
        u_showClipping: options.showClipping ?? false,
        u_gamutWarn: options.gamutWarn ?? false,
      }),
    );
  }

  /** The edited photo in linear light at `output` size, reused while its inputs are the same. */
  private editedTexture(
    resources: GpuResources,
    source: Source,
    output: Size,
    displayed: Size,
    options: RenderOptions,
  ): WebGLTexture {
    const { edits, curve, lut, geometry, cameraMatrix } = options;
    const orNull = <T>(list: readonly T[] | undefined) => (list?.length ? list : null);
    const key = [
      ...[source.generation, this.analysisVersion, output.width, output.height],
      ...[edits, curve, lut, geometry, cameraMatrix],
      ...[orNull(options.locals), orNull(options.retouch), orNull(options.redEye)],
    ];
    if (this.frame && key.every((value, i) => value === this.frame!.key[i])) {
      return this.frame.texture;
    }
    this.dropFrame();

    // Assembling the steps also builds the blurred guides. They are shared with exports,
    // so build them now, before the photo's sampling is switched for the preview.
    const steps = linearStepsFor(resources, source, displayed, options);
    if (steps.length === 0 && !hasLocals(options)) return source.texture;
    if (hasLocals(options)) {
      for (const { params } of options.locals ?? []) {
        const merged = { ...edits!, ...params };
        toneHsStepFor(resources, merged, geometry, displayed, source);
        presenceStepsFor(resources, merged, geometry, displayed, source);
      }
    }
    this.frame = resources.source.withMinification((): CachedFrame => {
      if (!hasLocals(options)) {
        resources.pipeline.freeSpare(); // Only masks need the extra targets.
        const request = { source: source.texture, ...output, steps };
        return { key, texture: resources.pipeline.renderToTexture(request), owned: null };
      }
      const { pipeline } = resources;
      const owned = composeEdited(resources, pipeline, source, output, displayed, options);
      return { key, texture: owned.texture, owned };
    });
    return this.frame.texture;
  }

  /** Forgets the cached preview. */
  private dropFrame(): void {
    const owned = this.frame?.owned;
    this.frame = null;
    if (owned) this.resources?.pipeline.release(owned);
  }

  /** The loaded photo with its upload number, or `null`. */
  private currentSource(): Source | null {
    const target = this.resources?.source.current;
    if (!target) return null;
    const { texture, width, height } = target;
    return { texture, width, height, generation: this.conversions };
  }

  /** Before/after split: the original left of a screen-space divider, the edit right of it. */
  private drawSplit(
    resources: GpuResources,
    source: Source,
    edited: WebGLTexture,
    output: Size,
    { geometry }: RenderOptions,
    uniforms: Uniforms,
  ): void {
    const { gl, capabilities } = resources.context;
    const step = geometrySteps(resources.passes, geometry)[0];
    const before = step
      ? createRenderTarget(gl, output.width, output.height, capabilities.renderFormat)
      : null;
    try {
      resources.source.withMinification(() => {
        if (step && before) step.pass.run(source.texture, before, step.uniforms);
        resources.passes.splitOutput.run(edited, null, uniforms, [
          { name: 'u_before', texture: before?.texture ?? source.texture, unit: 1 },
        ]);
      });
    } finally {
      if (before) deleteRenderTarget(gl, before);
    }
  }

  /**
   * The untouched photo (no edits, no crop or rotation) scaled so its long edge is
   * at most `maxEdge`, as sRGB pixels top row first. Used to analyse the photo
   * (subject / sky / depth maps) without reading it back at full size.
   *
   * @returns `null` if no photo is loaded or the context is lost.
   */
  readAnalysisSample(maxEdge: number): ImageData | null {
    const resources = this.resources;
    if (!resources || resources.context.gl.isContextLost()) return null;
    const source = resources.source.current;
    if (!source || !this.image) return null;

    const { gl } = resources.context;
    const { width, height } = fitWithin(this.image, maxEdge);
    const target = createRenderTarget(gl, width, height, 'rgba8');
    try {
      resources.offscreen.render({
        source: source.texture,
        width,
        height,
        output: target,
        steps: [
          {
            pass: resources.passes.linearToSrgb,
            uniforms: { u_ditherAmount: 0, u_background: [0, 0, 0], u_showClipping: false },
          },
        ],
      });
      const px = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
      return new ImageData(new Uint8ClampedArray(px.buffer), width, height);
    } finally {
      deleteRenderTarget(gl, target);
    }
  }

  /**
   * Renders the photo to a small (≤256px long-edge) offscreen target and reads it
   * back, for building a live histogram without touching the on-screen canvas.
   * Clipping and dither are off so bins reflect the true encoded values.
   *
   * @param edits Adjustments to apply, so the bins reflect the edited image.
   * @returns The downsampled sRGB pixels, top row first, or `null` if no photo is loaded.
   */
  readHistogramSample(
    edits?: EditParams,
    geometry?: Geometry,
    curve?: ChannelCurves,
    lut?: CubeLut | null,
    locals?: readonly LocalAdjustment[],
    retouch?: readonly RetouchSpot[],
    redEye?: readonly RedEyeSpot[],
  ): ImageData | null {
    if (!this.image || !this.resources || this.resources.context.gl.isContextLost()) return null;

    const output = fitWithin(displayedSize(this.image, geometry), HISTOGRAM_MAX_EDGE);
    const options = { edits, geometry, curve, lut, locals, retouch, redEye };
    return this.readEdited(output, options, 0);
  }

  /**
   * Renders the photo at its full loaded resolution, ignoring zoom, and reads it
   * back as 8-bit sRGB pixels, top row first. The target is freed before returning
   * (ARCHITECTURE §4: exports never reuse preview buffers).
   *
   * @param edits Adjustments to bake in. Defaults to the untouched photo.
   * @throws {Error} If no photo is loaded or the context is lost.
   * @throws {FramebufferError} If the full-size target cannot be allocated.
   */
  readImage(
    edits?: EditParams,
    geometry?: Geometry,
    curve?: ChannelCurves,
    lut?: CubeLut | null,
    locals?: readonly LocalAdjustment[],
    retouch?: readonly RetouchSpot[],
    redEye?: readonly RedEyeSpot[],
  ): ImageData {
    const resources = this.requireResources();
    if (!this.image) throw new Error('There is no photo to export.');
    const options = { edits, geometry, curve, lut, locals, retouch, redEye };
    try {
      return this.readEdited(displayedSize(this.image, geometry), options, EIGHT_BIT_STEP);
    } finally {
      resources.offscreen.dispose(); // Hand the full-size working memory straight back.
    }
  }

  /** Renders the edited photo offscreen at `output` size and reads it back, top row first. */
  private readEdited(output: Size, options: RenderOptions, dither: number): ImageData {
    const resources = this.requireResources();
    const source = this.currentSource();
    if (!source || !this.image) throw new Error('There is no photo to read.');
    const { gl } = resources.context;
    const { offscreen } = resources;
    const displayed = displayedSize(this.image, options.geometry);
    const encode: PassStep = {
      pass: resources.passes.linearToSrgb,
      uniforms: {
        u_ditherAmount: dither,
        u_background: [0, 0, 0],
        u_showClipping: false,
        u_gamutWarn: false,
      },
    };
    const target = createRenderTarget(gl, output.width, output.height, 'rgba8');
    try {
      if (hasLocals(options)) {
        const edited = composeEdited(resources, offscreen, source, output, displayed, options);
        try {
          encode.pass.run(edited.texture, target, encode.uniforms);
        } finally {
          offscreen.release(edited);
        }
      } else {
        const steps = [...linearStepsFor(resources, source, displayed, options), encode];
        offscreen.render({ source: source.texture, ...output, output: target, steps });
      }
      // readPixels always allocates a plain ArrayBuffer; wrap it without copying.
      // Offscreen targets keep image row 0 at texture row 0, so no flip is needed.
      const pixels = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
      return new ImageData(new Uint8ClampedArray(pixels.buffer), output.width, output.height);
    } finally {
      deleteRenderTarget(gl, target);
    }
  }

  /**
   * Reads one pixel of the linear source (pre-adjustment) for the white-balance
   * eyedropper. Coordinates are normalised, `(0,0)` the top-left of the image.
   *
   * @returns Linear RGB, or `null` if no photo is loaded or the context is lost.
   */
  readSourcePixel(x: number, y: number): [number, number, number] | null {
    const resources = this.resources;
    if (!resources || resources.context.gl.isContextLost()) return null;
    const source = resources.source.current;
    if (!source || !this.image) return null;

    const { gl } = resources.context;
    const clamp = (v: number, max: number) => Math.min(max, Math.max(0, Math.round(v)));
    const px = clamp(x * (source.width - 1), source.width - 1);
    const py = clamp(y * (source.height - 1), source.height - 1);
    // GPUs without float render targets keep the photo in 8 bits and can only be read as such.
    const isFloat = source.format === 'rgba16f';
    const pixel = isFloat ? new Float32Array(4) : new Uint8Array(4);
    const scale = isFloat ? 1 : 1 / 255;
    gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
    gl.readPixels(px, py, 1, 1, gl.RGBA, isFloat ? gl.FLOAT : gl.UNSIGNED_BYTE, pixel);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [(pixel[0] ?? 0) * scale, (pixel[1] ?? 0) * scale, (pixel[2] ?? 0) * scale];
  }

  /** Frees all GPU resources and stops listening for context events. */
  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const resources = this.resources;
    this.dropFrame();
    this.resources = null;
    this.image = null;
    if (!resources || resources.context.gl.isContextLost()) return;
    resources.source.release();
    resources.analysis.dispose();
    resources.pipeline.dispose();
    resources.offscreen.dispose();
    resources.passes.dispose();
    resources.curveLut.dispose();
    resources.lut3d.dispose();
    resources.guide.dispose();
    resources.fineGuide.dispose();
    resources.hazeGuide.dispose();
  }

  private requireResources(): GpuResources {
    if (!this.resources) throw new Error('The GPU context is lost; wait for it to be restored.');
    return this.resources;
  }

  private readonly handleContextLost = (event: Event): void => {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    // Every GPU object is already invalid; there is nothing to delete.
    this.resources = null;
    this.image = null;
    this.frame = null;
    this.callbacks.onContextLost?.();
  };

  private readonly handleContextRestored = (): void => {
    try {
      this.resources = createResources(this.canvas);
    } catch (error) {
      this.callbacks.onRestoreFailed?.(error);
      return;
    }
    this.callbacks.onContextRestored?.();
  };
}
