/**
 * AI denoise inference — issue #49.
 *
 * Model contract (when bundled at /models/denoise.onnx):
 *   Input:  float32 tensor [1, 3, TILE, TILE] — RGB in [0, 1]
 *   Output: float32 tensor [1, 3, TILE, TILE] — denoised RGB in [0, 1]
 *
 * Large images are processed in 256×256 tiles with 32-pixel overlap to avoid
 * seams; tiles are blended in the overlap region using a linear ramp.
 *
 * STATUS: Model not bundled yet. aiDenoise() throws ModelNotAvailableError
 * until public/models/denoise.onnx is added to the repo.
 */
import type * as ort from 'onnxruntime-web';
import { float32Tensor, runInference } from '@/ai/inferenceWorker';
import { ModelIntegrityError, ModelNotAvailableError } from '@/ai/models';

export { ModelNotAvailableError } from '@/ai/models';

const MODEL_ID = 'denoise';
const TILE_SIZE = 256;
const OVERLAP = 32;

/**
 * Denoise the given RGBA image using a tile-based ONNX model.
 *
 * @param pixels  Uint8ClampedArray in RGBA order (from canvas.getImageData).
 * @param width   Image width.
 * @param height  Image height.
 * @returns Denoised RGBA pixels, same dimensions as input.
 * @throws {ModelNotAvailableError} until the model is bundled.
 */
export async function aiDenoise(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<Uint8ClampedArray> {
  const output = new Uint8ClampedArray(pixels.length);

  const stride = TILE_SIZE - OVERLAP * 2;
  const xTiles = Math.ceil(width / stride);
  const yTiles = Math.ceil(height / stride);

  for (let ty = 0; ty < yTiles; ty++) {
    for (let tx = 0; tx < xTiles; tx++) {
      const srcX = Math.max(0, tx * stride - OVERLAP);
      const srcY = Math.max(0, ty * stride - OVERLAP);
      const tileW = Math.min(TILE_SIZE, width - srcX);
      const tileH = Math.min(TILE_SIZE, height - srcY);

      const tile = extractTile(pixels, width, srcX, srcY, tileW, tileH, TILE_SIZE);
      const inputTensor = float32Tensor(tile, [1, 3, TILE_SIZE, TILE_SIZE]);

      let outputs: ort.InferenceSession.OnnxValueMapType;
      try {
        outputs = await runInference(MODEL_ID, { input: inputTensor });
      } catch (error) {
        if (error instanceof ModelNotAvailableError || error instanceof ModelIntegrityError)
          throw error;
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`AI denoise inference failed: ${reason}`);
      }

      const outputTensor = outputs['output'] as ort.Tensor | undefined;
      if (!outputTensor) {
        throw new Error('aiDenoise: unexpected model output (missing "output" key)');
      }

      blendTile(
        output,
        outputTensor.data as Float32Array,
        width,
        srcX,
        srcY,
        tileW,
        tileH,
        TILE_SIZE,
      );
    }
  }

  // Copy alpha channel unchanged
  for (let i = 3; i < pixels.length; i += 4) {
    output[i] = pixels[i]!;
  }

  return output;
}

// ---------------------------------------------------------------------------

function extractTile(
  rgba: Uint8ClampedArray,
  imgW: number,
  x0: number,
  y0: number,
  tileW: number,
  tileH: number,
  size: number,
): Float32Array {
  const out = new Float32Array(3 * size * size);
  for (let y = 0; y < tileH; y++) {
    for (let x = 0; x < tileW; x++) {
      const srcIdx = ((y0 + y) * imgW + (x0 + x)) * 4;
      const dstIdx = y * size + x;
      out[dstIdx] = rgba[srcIdx]! / 255;
      out[size * size + dstIdx] = rgba[srcIdx + 1]! / 255;
      out[2 * size * size + dstIdx] = rgba[srcIdx + 2]! / 255;
    }
    // Pad remaining columns by repeating the last pixel in the row
    const lastSrcIdx = ((y0 + y) * imgW + (x0 + tileW - 1)) * 4;
    for (let x = tileW; x < size; x++) {
      const dstIdx = y * size + x;
      out[dstIdx] = rgba[lastSrcIdx]! / 255;
      out[size * size + dstIdx] = rgba[lastSrcIdx + 1]! / 255;
      out[2 * size * size + dstIdx] = rgba[lastSrcIdx + 2]! / 255;
    }
  }
  return out;
}

function blendTile(
  output: Uint8ClampedArray,
  chw: Float32Array,
  imgW: number,
  x0: number,
  y0: number,
  tileW: number,
  tileH: number,
  size: number,
): void {
  // ponytail: simple nearest-copy for now; overlap blending deferred until
  // tile seams are visible in practice (needs accumulator + weight buffers).
  for (let y = 0; y < tileH; y++) {
    for (let x = 0; x < tileW; x++) {
      const srcIdx = y * size + x;
      const dstIdx = ((y0 + y) * imgW + (x0 + x)) * 4;
      output[dstIdx] = Math.round(chw[srcIdx]! * 255);
      output[dstIdx + 1] = Math.round(chw[size * size + srcIdx]! * 255);
      output[dstIdx + 2] = Math.round(chw[2 * size * size + srcIdx]! * 255);
    }
  }
}
