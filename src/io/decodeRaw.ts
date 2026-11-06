/**
 * RAW decode via libraw-wasm (issue #42, ADR-004).
 *
 * Returns linear 16-bit RGB pixels in camera color space plus the 3×3
 * camera-to-XYZ_D50 matrix extracted from the file's metadata, so the
 * renderer can apply a color-space transform (issue #43).
 */
import LibRaw from 'libraw-wasm';

export interface RawDecodeResult {
  /** Linear 16-bit RGB, interleaved, in camera color space. */
  pixels: Uint16Array;
  width: number;
  height: number;
  cameraMake: string;
  cameraModel: string;
  /**
   * 3×3 camera-to-XYZ_D50 matrix (row-major), derived from the
   * 4×3 `cam_xyz` block in LibRaw's color metadata.
   * Falls back to identity if not present in the file.
   */
  colorMatrix: Float64Array;
}

const IDENTITY_3X3 = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

export interface DecodeRawOptions {
  /**
   * LibRaw `user_qual`: demosaic algorithm.
   * 0 = linear, 1 = VNG, 2 = PPG, 3 = AHD (default), 11 = DHT, 12 = AAHD.
   */
  userQual?: number;
}

/**
 * Decode a RAW image buffer.
 *
 * The promise rejects if LibRaw cannot decode the file (unsupported format,
 * corrupt data, etc.).
 */
export async function decodeRaw(
  buffer: ArrayBuffer,
  options: DecodeRawOptions = {},
): Promise<RawDecodeResult> {
  const { userQual = 3 } = options;
  const raw = new LibRaw();
  try {
    await raw.open(buffer, {
      outputBps: 16,
      outputColor: 0, // camera color space (no profile)
      useCameraWb: true,
      noAutoBright: true,
      gamm: [1, 1], // linear — no gamma
      userQual,
    });

    const [meta, imgData] = await Promise.all([raw.metadata(false), raw.imageData()]);

    if (!imgData) throw new Error('libraw-wasm: imageData() returned nothing');

    const pixels =
      imgData.data instanceof Uint16Array
        ? imgData.data
        : new Uint16Array(
            imgData.data.buffer,
            imgData.data.byteOffset,
            imgData.data.byteLength / 2,
          );

    // cam_xyz is a 4×3 matrix; take the first 3 rows (R, G, B channels).
    const camXyz = meta?.color_data?.cam_xyz;
    const colorMatrix = camXyz
      ? new Float64Array([
          camXyz[0]![0]!,
          camXyz[0]![1]!,
          camXyz[0]![2]!,
          camXyz[1]![0]!,
          camXyz[1]![1]!,
          camXyz[1]![2]!,
          camXyz[2]![0]!,
          camXyz[2]![1]!,
          camXyz[2]![2]!,
        ])
      : IDENTITY_3X3.slice();

    return {
      pixels,
      width: imgData.width,
      height: imgData.height,
      cameraMake: meta?.camera_make ?? '',
      cameraModel: meta?.camera_model ?? '',
      colorMatrix,
    };
  } finally {
    raw.dispose();
  }
}
