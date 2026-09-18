/** GLSL sources, bundled as plain strings through Vite's `?raw` import suffix. */
import curveFrag from '@/engine/shaders/curve.frag?raw';
import exposureContrastFrag from '@/engine/shaders/exposure_contrast.frag?raw';
import fullscreenVert from '@/engine/shaders/fullscreen.vert?raw';
import geometryFrag from '@/engine/shaders/geometry.frag?raw';
import grainFrag from '@/engine/shaders/grain.frag?raw';
import linearToSrgbFrag from '@/engine/shaders/linear_to_srgb.frag?raw';
import passthroughFrag from '@/engine/shaders/passthrough.frag?raw';
import splitOutputFrag from '@/engine/shaders/split_output.frag?raw';
import srgbToLinearFrag from '@/engine/shaders/srgb_to_linear.frag?raw';
import vibranceSaturationFrag from '@/engine/shaders/vibrance_saturation.frag?raw';
import vignetteFrag from '@/engine/shaders/vignette.frag?raw';
import whiteBalanceFrag from '@/engine/shaders/white_balance.frag?raw';
import whitesBlacksFrag from '@/engine/shaders/whites_blacks.frag?raw';

export const SHADERS = {
  fullscreenVert,
  passthroughFrag,
  srgbToLinearFrag,
  linearToSrgbFrag,
  exposureContrastFrag,
  curveFrag,
  whiteBalanceFrag,
  whitesBlacksFrag,
  vibranceSaturationFrag,
  vignetteFrag,
  grainFrag,
  geometryFrag,
  splitOutputFrag,
} as const;
