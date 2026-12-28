/**
 * RAW decode via libraw-wasm (issue #42, ADR-004).
 *
 * LibRaw converts the camera's own colours to sRGB, using the matrix in its database or
 * in the file, and applies the sRGB curve. The result is an ordinary sRGB image, which
 * is what the rest of the app expects of every photo.
 *
 * ponytail: 8 bits per channel, like every other format, because photos travel as
 * `ImageBitmap`. Keeping RAW's extra highlight range needs a 16-bit path to the GPU.
 */
import LibRaw from 'libraw-wasm';

/** LibRaw `output_color`: 0 = camera, 1 = sRGB. */
const OUTPUT_SRGB = 1;
/**
 * The sRGB transfer curve as LibRaw takes it: 1/power, then the slope of the linear toe.
 * libraw-wasm silently ignores anything but LibRaw's full six values, although its types
 * ask for two.
 */
const SRGB_GAMMA = [1 / 2.4, 12.92, 0, 0, 0, 0] as unknown as [number, number];
const DEFAULT_DEMOSAIC = 3;

export interface DecodeRawOptions {
  /**
   * LibRaw `user_qual`: demosaic algorithm.
   * 0 = linear, 1 = VNG, 2 = PPG, 3 = AHD (default), 11 = DHT, 12 = AAHD.
   */
  userQual?: number;
}

/**
 * Decodes a RAW image buffer to upright sRGB pixels.
 *
 * @throws If LibRaw cannot decode the file (unsupported camera, corrupt data, etc.).
 */
export async function decodeRaw(
  buffer: ArrayBuffer,
  { userQual = DEFAULT_DEMOSAIC }: DecodeRawOptions = {},
): Promise<ImageData> {
  const raw = new LibRaw();
  try {
    await raw.open(new Uint8Array(buffer), {
      outputBps: 8,
      outputColor: OUTPUT_SRGB,
      gamm: SRGB_GAMMA,
      useCameraWb: true,
      noAutoBright: true, // Keep the exposure the photographer chose.
      userQual,
    });
    const image = await raw.imageData();
    if (!image) throw new Error('LibRaw returned no image.');
    const { width, height, colors, data } = image;
    const isColor = colors >= 3; // Monochrome cameras produce a single channel.
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let from = 0, to = 0; to < rgba.length; from += colors, to += 4) {
      rgba[to] = data[from]!;
      rgba[to + 1] = data[isColor ? from + 1 : from]!;
      rgba[to + 2] = data[isColor ? from + 2 : from]!;
      rgba[to + 3] = 255;
    }
    return new ImageData(rgba, width, height);
  } finally {
    raw.dispose();
  }
}
