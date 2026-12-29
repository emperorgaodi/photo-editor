/** GLSL sources, bundled as plain strings through Vite's `?raw` import suffix. */
import agxFrag from '@/engine/shaders/agx.frag?raw';
import calibrationFrag from '@/engine/shaders/calibration.frag?raw';
import cameraMatrixFrag from '@/engine/shaders/camera_matrix.frag?raw';
import blurFrag from '@/engine/shaders/blur.frag?raw';
import curveFrag from '@/engine/shaders/curve.frag?raw';
import defringeFrag from '@/engine/shaders/defringe.frag?raw';
import dehazeFrag from '@/engine/shaders/dehaze.frag?raw';
import exposureContrastFrag from '@/engine/shaders/exposure_contrast.frag?raw';
import fullscreenVert from '@/engine/shaders/fullscreen.vert?raw';
import geometryFrag from '@/engine/shaders/geometry.frag?raw';
import gradingFrag from '@/engine/shaders/grading.frag?raw';
import lensCorrectionFrag from '@/engine/shaders/lens_correction.frag?raw';
import grainFrag from '@/engine/shaders/grain.frag?raw';
import hslFrag from '@/engine/shaders/hsl.frag?raw';
import linearToSrgbFrag from '@/engine/shaders/linear_to_srgb.frag?raw';
import lut3dFrag from '@/engine/shaders/lut3d.frag?raw';
import localContrastFrag from '@/engine/shaders/local_contrast.frag?raw';
import luminanceFrag from '@/engine/shaders/luminance.frag?raw';
import maskAiFrag from '@/engine/shaders/mask_ai.frag?raw';
import maskBrushFrag from '@/engine/shaders/mask_brush.frag?raw';
import maskColorRangeFrag from '@/engine/shaders/mask_color_range.frag?raw';
import maskDepthFrag from '@/engine/shaders/mask_depth.frag?raw';
import maskLinearFrag from '@/engine/shaders/mask_linear.frag?raw';
import maskLuminanceFrag from '@/engine/shaders/mask_luminance.frag?raw';
import maskRadialFrag from '@/engine/shaders/mask_radial.frag?raw';
import maskRefineFrag from '@/engine/shaders/mask_refine.frag?raw';
import minChannelFrag from '@/engine/shaders/min_channel.frag?raw';
import maskCombineFrag from '@/engine/shaders/mask_combine.frag?raw';
import mixMaskFrag from '@/engine/shaders/mix_mask.frag?raw';
import redEyeFrag from '@/engine/shaders/red_eye.frag?raw';
import retouchFrag from '@/engine/shaders/retouch.frag?raw';
import noiseReductionFrag from '@/engine/shaders/noise_reduction.frag?raw';
import passthroughFrag from '@/engine/shaders/passthrough.frag?raw';
import perspectiveFrag from '@/engine/shaders/perspective.frag?raw';
import sharpenFrag from '@/engine/shaders/sharpen.frag?raw';
import splitOutputFrag from '@/engine/shaders/split_output.frag?raw';
import srgbToLinearFrag from '@/engine/shaders/srgb_to_linear.frag?raw';
import toneHsFrag from '@/engine/shaders/tone_hs.frag?raw';
import vibranceSaturationFrag from '@/engine/shaders/vibrance_saturation.frag?raw';
import vignetteFrag from '@/engine/shaders/vignette.frag?raw';
import wbExposureContrastFrag from '@/engine/shaders/wb_exposure_contrast.frag?raw';
import whiteBalanceFrag from '@/engine/shaders/white_balance.frag?raw';
import whitesBlacksFrag from '@/engine/shaders/whites_blacks.frag?raw';

export const SHADERS = {
  fullscreenVert,
  cameraMatrixFrag,
  passthroughFrag,
  srgbToLinearFrag,
  linearToSrgbFrag,
  exposureContrastFrag,
  curveFrag,
  luminanceFrag,
  blurFrag,
  toneHsFrag,
  localContrastFrag,
  minChannelFrag,
  defringeFrag,
  dehazeFrag,
  sharpenFrag,
  noiseReductionFrag,
  redEyeFrag,
  retouchFrag,
  hslFrag,
  gradingFrag,
  lensCorrectionFrag,
  agxFrag,
  lut3dFrag,
  maskAiFrag,
  maskBrushFrag,
  maskColorRangeFrag,
  maskDepthFrag,
  maskLinearFrag,
  maskRadialFrag,
  maskRefineFrag,
  maskLuminanceFrag,
  maskCombineFrag,
  mixMaskFrag,
  wbExposureContrastFrag,
  whiteBalanceFrag,
  whitesBlacksFrag,
  vibranceSaturationFrag,
  vignetteFrag,
  grainFrag,
  geometryFrag,
  perspectiveFrag,
  splitOutputFrag,
  calibrationFrag,
} as const;
