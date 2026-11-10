/**
 * AI subject mask: runs the bundled U²-Netp salient-object model (issue #184).
 *
 * Model contract (verified, see public/models/MODELS.md):
 *   Input  `input.1`  float32 [1, 3, 320, 320] — RGB 0..1, ImageNet-normalised
 *   Output `1959`     float32 [1, 1, 320, 320] — fused probability map (the other six
 *                     outputs are side outputs and are ignored)
 *
 * The photo is squashed to 320×320, the output is min-max normalised (so a faint
 * subject still reaches full strength) and resized back to the photo's size.
 */
import type * as ort from 'onnxruntime-web';
import { float32Tensor, runInference } from '@/ai/inferenceWorker';
import { ModelIntegrityError, ModelNotAvailableError } from '@/ai/models';
import {
  IMAGENET_MEAN,
  IMAGENET_STD,
  minMaxNormalize,
  resizePlane,
  rgbaToNormalizedChw,
} from '@/ai/resample';

export { ModelNotAvailableError } from '@/ai/models';

const MODEL_ID = 'u2netp';
const INPUT_NAME = 'input.1';
const OUTPUT_NAME = '1959';
const MODEL_SIZE = 320;

export interface MaskResult {
  /** Float32Array of length width*height, values in [0, 1]. */
  mask: Float32Array;
  width: number;
  height: number;
}

/**
 * Subject coverage for the given RGBA pixels.
 *
 * @throws {ModelNotAvailableError} The model file is missing or could not be fetched.
 * @throws {ModelIntegrityError} The model does not match its checksum.
 */
export async function aiMask(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): Promise<MaskResult> {
  const input = rgbaToNormalizedChw(
    pixels,
    width,
    height,
    MODEL_SIZE,
    MODEL_SIZE,
    IMAGENET_MEAN,
    IMAGENET_STD,
  );
  let outputs: ort.InferenceSession.OnnxValueMapType;
  try {
    outputs = await runInference(MODEL_ID, {
      [INPUT_NAME]: float32Tensor(input, [1, 3, MODEL_SIZE, MODEL_SIZE]),
    });
  } catch (error) {
    if (error instanceof ModelNotAvailableError || error instanceof ModelIntegrityError)
      throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`AI mask inference failed: ${reason}`);
  }
  const output = outputs[OUTPUT_NAME] as ort.Tensor | undefined;
  if (!output) throw new Error(`aiMask: unexpected model output (missing "${OUTPUT_NAME}")`);

  const probability = toProbability(output.data as Float32Array);
  const mask = resizePlane(minMaxNormalize(probability), MODEL_SIZE, MODEL_SIZE, width, height);
  return { mask, width, height };
}

/** The model already outputs 0..1; if a build returns raw logits, squash them. */
function toProbability(values: Float32Array): Float32Array {
  let outside = false;
  for (const v of values) {
    if (v < 0 || v > 1) {
      outside = true;
      break;
    }
  }
  if (!outside) return values;
  return values.map((v) => 1 / (1 + Math.exp(-v)));
}
