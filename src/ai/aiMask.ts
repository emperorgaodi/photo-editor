/**
 * AI subject/sky mask inference — issue #48.
 *
 * Model contract (when bundled at /models/mask_subject.onnx):
 *   Input:  float32 tensor [1, 3, H, W] — RGB in [0, 1], bilinear-resized to 512×512
 *   Output: float32 tensor [1, 1, H, W] — per-pixel logit; sigmoid → coverage ∈ [0, 1]
 *
 * The mask is upscaled back to the original image dimensions and fed as `u_mask`
 * into the maskColorRange pass so the caller can apply selective adjustments.
 *
 * STATUS: Model not bundled yet. aiMask() throws ModelNotAvailableError until
 * public/models/mask_subject.onnx is added to the repo.
 */
import type * as ort from 'onnxruntime-web';
import { float32Tensor, runInference } from '@/ai/inferenceWorker';
import { ModelIntegrityError, ModelNotAvailableError } from '@/ai/models';

export { ModelNotAvailableError } from '@/ai/models';

const MODEL_ID = 'mask_subject';
const MODEL_SIZE = 512;

export interface MaskResult {
  /** Float32Array of length width*height, values ∈ [0, 1]. */
  mask: Float32Array;
  width: number;
  height: number;
}

/**
 * Generate a subject/sky mask for the given image pixels.
 *
 * @param pixels  Uint8ClampedArray in RGBA order (from canvas.getImageData).
 * @param width   Image width in pixels.
 * @param height  Image height in pixels.
 * @throws {ModelNotAvailableError} until the model is bundled.
 */
export async function aiMask(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<MaskResult> {
  const input = resizeAndNormalize(pixels, width, height, MODEL_SIZE);
  const inputTensor = float32Tensor(input, [1, 3, MODEL_SIZE, MODEL_SIZE]);

  let outputs: ort.InferenceSession.OnnxValueMapType;
  try {
    outputs = await runInference(MODEL_ID, { input: inputTensor });
  } catch (error) {
    if (error instanceof ModelNotAvailableError || error instanceof ModelIntegrityError)
      throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`AI mask inference failed: ${reason}`);
  }

  const outputTensor = outputs['output'] as ort.Tensor | undefined;
  if (!outputTensor) {
    throw new Error('aiMask: unexpected model output (missing "output" key)');
  }

  const logits = outputTensor.data as Float32Array;
  const mask = upsampleMask(applySigmoid(logits), MODEL_SIZE, MODEL_SIZE, width, height);
  return { mask, width, height };
}

// ---------------------------------------------------------------------------

function resizeAndNormalize(
  rgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  size: number,
): Float32Array {
  // CHW float32: [R channel, G channel, B channel], each size*size floats
  const out = new Float32Array(3 * size * size);
  const scaleX = srcW / size;
  const scaleY = srcH / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * scaleX));
      const sy = Math.min(srcH - 1, Math.floor(y * scaleY));
      const srcIdx = (sy * srcW + sx) * 4;
      out[y * size + x] = rgba[srcIdx]! / 255;
      out[size * size + y * size + x] = rgba[srcIdx + 1]! / 255;
      out[2 * size * size + y * size + x] = rgba[srcIdx + 2]! / 255;
    }
  }
  return out;
}

function applySigmoid(logits: Float32Array): Float32Array {
  const out = new Float32Array(logits.length);
  for (let i = 0; i < logits.length; i++) {
    out[i] = 1 / (1 + Math.exp(-logits[i]!));
  }
  return out;
}

function upsampleMask(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const out = new Float32Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * scaleX));
      const sy = Math.min(srcH - 1, Math.floor(y * scaleY));
      out[y * dstW + x] = src[sy * srcW + sx]!;
    }
  }
  return out;
}
