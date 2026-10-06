/**
 * GPU texture creation and upload.
 *
 * Every texture uses clamp-to-edge wrapping, so sampling at image borders never
 * bleeds pixels from the opposite edge.
 */
import { TextureTooLargeError } from '@/engine/errors';

/**
 * `rgba8` holds 8-bit sRGB-encoded pixels as decoded. `rgba16f` holds linear
 * light with headroom above 1.0 — the working format for the render chain.
 * `r32f` is a single-channel 32-bit float, used for AI mask coverage textures.
 */
export type TextureFormat = 'rgba8' | 'rgba16f' | 'r32f';

export type TextureFilter = 'linear' | 'nearest';

export interface TextureOptions {
  width: number;
  height: number;
  format: TextureFormat;
  /** Initial pixels, row 0 first. Omit for an uninitialised render target. */
  data?: Uint8Array | Float32Array;
  /** Defaults to `linear`; half-float textures are filterable in core WebGL2. */
  filter?: TextureFilter;
}

interface FormatSpec {
  internalFormat: number;
  format: number;
  type: number;
}

function formatSpec(gl: WebGL2RenderingContext, options: TextureOptions): FormatSpec {
  if (options.format === 'rgba8') {
    return { internalFormat: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
  }
  if (options.format === 'r32f') {
    return { internalFormat: gl.R32F, format: gl.RED, type: gl.FLOAT };
  }
  // WebGL2 accepts FLOAT data for an RGBA16F texture and converts on upload.
  const type = options.data instanceof Float32Array ? gl.FLOAT : gl.HALF_FLOAT;
  return { internalFormat: gl.RGBA16F, format: gl.RGBA, type };
}

function applySampling(gl: WebGL2RenderingContext, filter: TextureFilter): void {
  const mode = filter === 'nearest' ? gl.NEAREST : gl.LINEAR;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/**
 * Throws if either dimension exceeds the GPU's texture size limit.
 * @throws {TextureTooLargeError}
 */
export function assertTextureFits(gl: WebGL2RenderingContext, width: number, height: number): void {
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  if (width > max || height > max) throw new TextureTooLargeError(width, height, max);
}

/**
 * Creates a 2D texture, optionally filled with pixel data.
 *
 * @throws {TextureTooLargeError} If the size exceeds `MAX_TEXTURE_SIZE`.
 * @throws {Error} If the GPU refuses to allocate a texture (e.g. context lost).
 */
export function createTexture(gl: WebGL2RenderingContext, options: TextureOptions): WebGLTexture {
  const { width, height, data = null, filter = 'linear' } = options;
  assertTextureFits(gl, width, height);

  const texture = gl.createTexture();
  if (!texture) throw new Error('The GPU could not allocate a texture.');

  const spec = formatSpec(gl, options);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  applySampling(gl, filter);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    spec.internalFormat,
    width,
    height,
    0,
    spec.format,
    spec.type,
    data,
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

/**
 * Uploads 16-bit linear RGB pixels (from a RAW decoder) as an RGBA16F texture.
 *
 * The source is Uint16Array with 3 components per pixel (R, G, B, no alpha).
 * Values are normalised to [0, 1] by dividing by 65535.
 *
 * @throws {TextureTooLargeError} If the dimensions exceed `MAX_TEXTURE_SIZE`.
 */
export function uploadRaw16(
  gl: WebGL2RenderingContext,
  pixels: Uint16Array,
  width: number,
  height: number,
): WebGLTexture {
  assertTextureFits(gl, width, height);

  // Convert interleaved RGB uint16 → RGBA float32 (alpha = 1).
  const rgba = new Float32Array(width * height * 4);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const src = i * 3;
    const dst = i * 4;
    rgba[dst]     = (pixels[src]!     / 65535);
    rgba[dst + 1] = (pixels[src + 1]! / 65535);
    rgba[dst + 2] = (pixels[src + 2]! / 65535);
    rgba[dst + 3] = 1;
  }

  const texture = gl.createTexture();
  if (!texture) throw new Error('The GPU could not allocate a texture.');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.FLOAT, rgba);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

/**
 * Uploads a decoded image as an 8-bit texture.
 *
 * Orientation, premultiplication and colour conversion were fixed when the
 * bitmap was created (see `io/decodeImage.ts`); WebGL ignores its own unpack
 * flags for `ImageBitmap` sources.
 *
 * @throws {TextureTooLargeError} If the bitmap exceeds `MAX_TEXTURE_SIZE`.
 */
export function uploadImageBitmap(gl: WebGL2RenderingContext, bitmap: ImageBitmap): WebGLTexture {
  const texture = createTexture(gl, {
    width: bitmap.width,
    height: bitmap.height,
    format: 'rgba8',
  });
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}
