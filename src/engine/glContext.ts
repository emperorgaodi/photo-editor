/**
 * WebGL2 context creation and capability detection.
 *
 * Capabilities are probed, not assumed: some devices advertise
 * `EXT_color_buffer_float` yet cannot complete a half-float framebuffer
 * (historically Safari), so we actually try one. See ARCHITECTURE §3 and §11.
 */
import { WebGLUnavailableError } from '@/engine/errors';
import { createRenderTarget, deleteRenderTarget } from '@/engine/renderTarget';
import type { TextureFormat } from '@/engine/texture';

export interface GlCapabilities {
  maxTextureSize: number;
  /** Whether `rgba16f` framebuffers work. When false the chain runs in 8-bit and can band. */
  hasFloatRenderTargets: boolean;
  /** Format the render chain should use on this device. */
  renderFormat: TextureFormat;
  /** Whether the canvas was created with Display-P3 color space (wide-gamut display detected). */
  isP3: boolean;
}

export interface GlContext {
  gl: WebGL2RenderingContext;
  capabilities: GlCapabilities;
}

/**
 * No depth, stencil or MSAA — the pipeline only draws full-screen triangles.
 * `premultipliedAlpha: false` keeps the canvas from altering colour values.
 */
export const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  antialias: false,
  depth: false,
  stencil: false,
  premultipliedAlpha: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

function supportsFloatRenderTargets(gl: WebGL2RenderingContext): boolean {
  if (!gl.getExtension('EXT_color_buffer_float')) return false;
  try {
    deleteRenderTarget(gl, createRenderTarget(gl, 1, 1, 'rgba16f'));
    return true;
  } catch {
    return false;
  }
}

/**
 * Creates a WebGL2 context on `canvas` configured for image processing.
 *
 * @throws {WebGLUnavailableError} If WebGL2 is unsupported or disabled.
 */
/** Returns true when the display has a wide-gamut P3 colour space. */
function detectP3Display(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(color-gamut: p3)').matches;
}

export function createGlContext(canvas: HTMLCanvasElement): GlContext {
  // Try P3 color space on wide-gamut displays; fall back to sRGB silently.
  const wantsP3 = detectP3Display();
  // colorSpace is not yet in the TS DOM types but is supported in Chrome/Safari.
  const p3Attrs = { ...CONTEXT_ATTRIBUTES, colorSpace: 'display-p3' } as WebGLContextAttributes;
  let gl = wantsP3 ? canvas.getContext('webgl2', p3Attrs) : null;
  const isP3 = gl !== null && wantsP3;
  if (!gl) gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
  if (!gl) throw new WebGLUnavailableError();

  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.PACK_ALIGNMENT, 1);

  const hasFloatRenderTargets = supportsFloatRenderTargets(gl);
  return {
    gl,
    capabilities: {
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      hasFloatRenderTargets,
      renderFormat: hasFloatRenderTargets ? 'rgba16f' : 'rgba8',
      isP3,
    },
  };
}
