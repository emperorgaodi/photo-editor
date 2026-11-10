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
import { createStandardPasses, ditherAmountFor, type StandardPasses } from '@/engine/passes';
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
   * 'proxy': render at ½ resolution for responsive slider feedback.
   * 'full' (default): render at native output resolution.
   */
  quality?: 'proxy' | 'full';
}

/** The linear-light chain (geometry + adjustments) for `edits`, or a passthrough if empty. */
function linearChain(
  passes: StandardPasses,
  geometry: Geometry | undefined,
  edits: EditParams | undefined,
  curveStep: PassStep | null = null,
  toneHsStep: PassStep | null = null,
  presenceSteps: readonly PassStep[] = [],
  detailSteps: readonly PassStep[] = [],
  retouchStepList: readonly PassStep[] = [],
): PassStep[] {
  const steps = [
    ...geometrySteps(passes, geometry),
    ...retouchStepList,
    ...adjustmentSteps(passes, edits, curveStep, toneHsStep, presenceSteps, detailSteps),
  ];
  return steps.length > 0 ? steps : [{ pass: passes.passthrough }];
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
  curveStep: PassStep | null = null,
  toneHsStep: PassStep | null = null,
  presenceSteps: readonly PassStep[] = [],
  detailSteps: readonly PassStep[] = [],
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
  pipeline: Pipeline;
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
    curveLut: new CurveLut(context.gl),
    lut3d: new Lut3d(context.gl),
    guide: new GuideTexture(context, passes),
    fineGuide: new GuideTexture(context, passes, FINE_SPACING),
    hazeGuide: new GuideTexture(context, passes, COARSE_SPACING, passes.minChannel),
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
  source: { texture: WebGLTexture; width: number; height: number },
  generation: number,
): PassStep | null {
  if (!edits || (edits.highlights === 0 && edits.shadows === 0)) return null;
  const geometryStep = geometrySteps(resources.passes, geometry)[0] ?? null;
  const key = `${generation}:${JSON.stringify(geometry ?? null)}`;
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
  source: { texture: WebGLTexture; width: number; height: number },
  generation: number,
): PassStep[] {
  if (!edits || (edits.clarity === 0 && edits.texture === 0 && edits.dehaze === 0)) return [];
  const geometryStep = geometrySteps(resources.passes, geometry)[0] ?? null;
  const key = `${generation}:${JSON.stringify(geometry ?? null)}`;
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
 * are zero). Both are full-resolution passes that sample their own input at pixel
 * offsets, so each gets the target's texel size. Noise reduction runs first so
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

/** The full linear-light step list (geometry → adjustments → curve/detail → LUT) for `edits`, minus the display encode. */
function linearStepsFor(
  resources: GpuResources,
  edits: EditParams | undefined,
  geometry: Geometry | undefined,
  curve: ChannelCurves | undefined,
  lut: CubeLut | null | undefined,
  output: Size,
  source: { texture: WebGLTexture; width: number; height: number },
  generation: number,
  retouch: readonly RetouchSpot[] | undefined = undefined,
  cameraMatrix?: Float32Array,
  redEye: readonly RedEyeSpot[] | undefined = undefined,
): PassStep[] {
  const steps = [
    ...geometrySteps(resources.passes, geometry),
    ...retouchSteps(resources.passes, retouch, output),
    ...redEyeSteps(resources.passes, redEye, output),
    ...(cameraMatrix
      ? [{ pass: resources.passes.cameraMatrix, uniforms: { u_matrix: cameraMatrix } }]
      : []),
    ...adjustmentSteps(
      resources.passes,
      edits,
      curveStepFor(resources, curve, edits),
      toneHsStepFor(resources, edits, geometry, output, source, generation),
      presenceStepsFor(resources, edits, geometry, output, source, generation),
      detailStepsFor(resources.passes, edits, output),
    ),
    ...lut3dStepFor(resources, lut),
  ];
  // A pipeline needs at least one pass; an unedited base copies the source.
  return steps.length > 0 ? steps : [{ pass: resources.passes.passthrough }];
}

/** What an image-driven mask needs to line its analysis map up with the output. */
interface MaskView {
  geometry: Geometry | undefined;
  output: Size;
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
      view.output,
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

/**
 * Renders the global chain into a linear target, then composites each local
 * adjustment over it by its mask. Returns the target holding the result (the
 * caller frees it). Locals apply only when global `edits` are present.
 */
function composeEdited(
  resources: GpuResources,
  source: { texture: WebGLTexture; width: number; height: number },
  output: Size,
  options: RenderOptions,
  generation: number,
): RenderTarget {
  const { gl } = resources.context;
  const format = resources.context.capabilities.renderFormat;
  const base = createRenderTarget(gl, output.width, output.height, format);
  resources.pipeline.render({
    source: source.texture,
    width: output.width,
    height: output.height,
    output: base,
    steps: linearStepsFor(
      resources,
      options.edits,
      options.geometry,
      options.curve,
      options.lut,
      output,
      source,
      generation,
      options.retouch,
      options.cameraMatrix,
      options.redEye,
    ),
  });

  const locals = options.edits ? (options.locals ?? []) : [];
  if (locals.length === 0) return base;

  const adjusted = createRenderTarget(gl, output.width, output.height, format);
  const maskRT = createRenderTarget(gl, output.width, output.height, format);
  const needsComposite = locals.some((local) => (local.components?.length ?? 0) > 0);
  const componentRT = needsComposite
    ? createRenderTarget(gl, output.width, output.height, format)
    : null;
  const compositeRT = needsComposite
    ? createRenderTarget(gl, output.width, output.height, format)
    : null;
  const needsRefine = locals.some((local) => isActiveRefine(local.refine));
  const refineA = needsRefine ? createRenderTarget(gl, output.width, output.height, format) : null;
  const refineB = needsRefine ? createRenderTarget(gl, output.width, output.height, format) : null;
  let current = base;
  let scratch = createRenderTarget(gl, output.width, output.height, format);
  try {
    for (const local of locals) {
      const merged = { ...options.edits!, ...local.params };
      resources.pipeline.render({
        source: source.texture,
        width: output.width,
        height: output.height,
        output: adjusted,
        steps: linearStepsFor(
          resources,
          merged,
          options.geometry,
          options.curve,
          options.lut,
          output,
          source,
          generation,
          options.retouch,
          options.cameraMatrix,
          options.redEye,
        ),
      });
      const maskView: MaskView = { geometry: options.geometry, output };
      renderMaskInto(resources, local.mask, source.texture, maskRT, maskView);
      // Ping-pong between maskRT and compositeRT, folding in each component.
      let coverage = maskRT;
      let target = compositeRT;
      if (componentRT && target) {
        for (const component of local.components ?? []) {
          renderMaskInto(resources, component.mask, source.texture, componentRT, maskView);
          resources.passes.maskCombine.run(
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
      resources.passes.mixMask.run(adjusted.texture, scratch, { u_invert: local.invert }, [
        { name: 'u_base', texture: current.texture, unit: 1 },
        { name: 'u_mask', texture: coverage.texture, unit: 2 },
      ]);
      const tmp = current;
      current = scratch;
      scratch = tmp;
    }
    return current;
  } finally {
    deleteRenderTarget(gl, adjusted);
    deleteRenderTarget(gl, maskRT);
    if (componentRT) deleteRenderTarget(gl, componentRT);
    if (compositeRT) deleteRenderTarget(gl, compositeRT);
    if (refineA) deleteRenderTarget(gl, refineA);
    if (refineB) deleteRenderTarget(gl, refineB);
    deleteRenderTarget(gl, scratch); // the stale result buffer; `current` is returned
  }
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
    this.resources?.analysis.clear();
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
  }

  /** Drops every analysis map (use when a different photo is opened). */
  clearAnalysisMaps(): void {
    this.resources?.analysis.clear();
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
    const source = resources.source.current;
    if (!source || !this.image) {
      clearCanvas(gl, background);
      return;
    }

    if (options.split != null) {
      this.renderSplit(view, background, options, source, this.image);
      return;
    }

    const viewport = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
    const fullOutput = displayedSize(this.image, options.geometry);
    const proxyScale = options.quality === 'proxy' ? 0.5 : 1;
    const output =
      proxyScale < 1
        ? {
            width: Math.max(1, Math.round(fullOutput.width * proxyScale)),
            height: Math.max(1, Math.round(fullOutput.height * proxyScale)),
          }
        : fullOutput;

    // Local adjustments need an offscreen composite; encode it to the canvas.
    if (hasLocals(options)) {
      const edited = composeEdited(resources, source, output, options, this.conversions);
      try {
        resources.passes.linearToSrgb.run(edited.texture, null, {
          u_ditherAmount: ditherAmountFor(null),
          u_uvTransform: uvTransform(view, viewport, output),
          u_background: background,
          u_showClipping: options.showClipping ?? false,
          u_gamutWarn: options.gamutWarn ?? false,
        });
      } finally {
        deleteRenderTarget(gl, edited);
      }
      return;
    }

    resources.pipeline.render({
      source: source.texture,
      width: output.width,
      height: output.height,
      steps: [
        ...geometrySteps(resources.passes, options.geometry),
        ...retouchSteps(resources.passes, options.retouch, output),
        ...adjustmentSteps(
          resources.passes,
          options.edits,
          curveStepFor(resources, options.curve, options.edits),
          toneHsStepFor(
            resources,
            options.edits,
            options.geometry,
            output,
            source,
            this.conversions,
          ),
          presenceStepsFor(
            resources,
            options.edits,
            options.geometry,
            output,
            source,
            this.conversions,
          ),
          detailStepsFor(resources.passes, options.edits, output),
        ),
        ...lut3dStepFor(resources, options.lut),
        {
          pass: resources.passes.linearToSrgb,
          uniforms: {
            u_ditherAmount: ditherAmountFor(null),
            u_uvTransform: uvTransform(view, viewport, output),
            u_background: background,
            // Set every frame; uniforms persist per program (Pass), so leaving it
            // unset would let a previous clipping frame leak into later renders.
            u_showClipping: options.showClipping ?? false,
            u_gamutWarn: options.gamutWarn ?? false,
          },
        },
      ],
    });
  }

  /**
   * Before/after split: renders the edited and original chains into two linear
   * targets and composites them to the canvas with a screen-space divider.
   */
  private renderSplit(
    view: View,
    background: Rgb,
    options: RenderOptions,
    source: { texture: WebGLTexture; width: number; height: number },
    image: Size,
  ): void {
    const resources = this.requireResources();
    const { gl } = resources.context;
    const format = resources.context.capabilities.renderFormat;
    const output = displayedSize(image, options.geometry);
    const after = createRenderTarget(gl, output.width, output.height, format);
    const before = createRenderTarget(gl, output.width, output.height, format);
    try {
      const chain = { source: source.texture, width: output.width, height: output.height };
      resources.pipeline.render({
        ...chain,
        output: after,
        steps: [
          ...linearChain(
            resources.passes,
            options.geometry,
            options.edits,
            curveStepFor(resources, options.curve, options.edits),
            toneHsStepFor(
              resources,
              options.edits,
              options.geometry,
              output,
              source,
              this.conversions,
            ),
            presenceStepsFor(
              resources,
              options.edits,
              options.geometry,
              output,
              source,
              this.conversions,
            ),
            detailStepsFor(resources.passes, options.edits, output),
            retouchSteps(resources.passes, options.retouch, output),
          ),
          ...lut3dStepFor(resources, options.lut),
        ],
      });
      resources.pipeline.render({
        ...chain,
        output: before,
        steps: linearChain(resources.passes, options.geometry, undefined),
      });
      const viewport = { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight };
      resources.passes.splitOutput.run(
        after.texture,
        null,
        {
          u_ditherAmount: ditherAmountFor(null),
          u_uvTransform: uvTransform(view, viewport, output),
          u_background: background,
          u_split: options.split ?? 0.5,
          u_viewportWidth: viewport.width,
        },
        [{ name: 'u_before', texture: before.texture, unit: 1 }],
      );
    } finally {
      deleteRenderTarget(gl, after);
      deleteRenderTarget(gl, before);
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
      resources.pipeline.render({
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
  ): ImageData | null {
    const resources = this.resources;
    if (!resources || resources.context.gl.isContextLost()) return null;
    const source = resources.source.current;
    if (!source || !this.image) return null;

    const { gl } = resources.context;
    const { width, height } = fitWithin(displayedSize(this.image, geometry), HISTOGRAM_MAX_EDGE);
    const target = createRenderTarget(gl, width, height, 'rgba8');
    const options: RenderOptions = { edits, geometry, curve, lut, locals, retouch };
    try {
      if (hasLocals(options)) {
        const edited = composeEdited(
          resources,
          source,
          { width, height },
          options,
          this.conversions,
        );
        try {
          resources.passes.linearToSrgb.run(edited.texture, target, {
            u_ditherAmount: 0,
            u_background: [0, 0, 0],
            u_showClipping: false,
          });
        } finally {
          deleteRenderTarget(gl, edited);
        }
        const px = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
        return new ImageData(new Uint8ClampedArray(px.buffer), width, height);
      }
      resources.pipeline.render({
        source: source.texture,
        width,
        height,
        output: target,
        steps: [
          ...geometrySteps(resources.passes, geometry),
          ...retouchSteps(resources.passes, retouch, { width, height }),
          ...adjustmentSteps(
            resources.passes,
            edits,
            curveStepFor(resources, curve, edits),
            toneHsStepFor(resources, edits, geometry, { width, height }, source, this.conversions),
            presenceStepsFor(
              resources,
              edits,
              geometry,
              { width, height },
              source,
              this.conversions,
            ),
            detailStepsFor(resources.passes, edits, { width, height }),
          ),
          ...lut3dStepFor(resources, lut),
          {
            pass: resources.passes.linearToSrgb,
            uniforms: { u_ditherAmount: 0, u_background: [0, 0, 0], u_showClipping: false },
          },
        ],
      });
      const pixels = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
      return new ImageData(new Uint8ClampedArray(pixels.buffer), width, height);
    } finally {
      deleteRenderTarget(gl, target);
    }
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
  ): ImageData {
    const resources = this.requireResources();
    const source = resources.source.current;
    if (!source || !this.image) throw new Error('There is no photo to export.');

    const { gl } = resources.context;
    const output = displayedSize(this.image, geometry);
    const target = createRenderTarget(gl, output.width, output.height, 'rgba8');
    const options: RenderOptions = { edits, geometry, curve, lut, locals, retouch };
    try {
      if (hasLocals(options)) {
        const edited = composeEdited(resources, source, output, options, this.conversions);
        try {
          resources.passes.linearToSrgb.run(edited.texture, target, {
            u_ditherAmount: ditherAmountFor(target),
            u_background: [0, 0, 0],
            u_showClipping: false,
          });
        } finally {
          deleteRenderTarget(gl, edited);
        }
        const px = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
        return new ImageData(new Uint8ClampedArray(px.buffer), output.width, output.height);
      }
      resources.pipeline.render({
        source: source.texture,
        width: output.width,
        height: output.height,
        output: target,
        steps: [
          ...geometrySteps(resources.passes, geometry),
          ...retouchSteps(resources.passes, retouch, output),
          ...adjustmentSteps(
            resources.passes,
            edits,
            curveStepFor(resources, curve, edits),
            toneHsStepFor(resources, edits, geometry, output, source, this.conversions),
            presenceStepsFor(resources, edits, geometry, output, source, this.conversions),
            detailStepsFor(resources.passes, edits, output),
          ),
          ...lut3dStepFor(resources, lut),
          {
            pass: resources.passes.linearToSrgb,
            uniforms: {
              u_ditherAmount: ditherAmountFor(target),
              u_background: [0, 0, 0],
              u_showClipping: false,
            },
          },
        ],
      });
      // readPixels always allocates a plain ArrayBuffer; wrap it without copying.
      const pixels = readRgba8(gl, target) as Uint8Array<ArrayBuffer>;
      // Offscreen targets keep image row 0 at texture row 0, so no flip is needed.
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
    const pixel = new Float32Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
    gl.readPixels(px, py, 1, 1, gl.RGBA, gl.FLOAT, pixel);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0];
  }

  /** Frees all GPU resources and stops listening for context events. */
  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    const resources = this.resources;
    this.resources = null;
    this.image = null;
    if (!resources || resources.context.gl.isContextLost()) return;
    resources.source.release();
    resources.analysis.dispose();
    resources.pipeline.dispose();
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
