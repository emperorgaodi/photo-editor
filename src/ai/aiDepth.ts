/**
 * AI depth estimate: runs the bundled Depth Anything V2 Small model (issue #185).
 *
 * Model contract (verified, see public/models/MODELS.md):
 *   Input  `pixel_values`    float32 [1, 3, H, W] — RGB 0..1, ImageNet-normalised; H and W
 *                            must be multiples of 14 (the model's patch size)
 *   Output `predicted_depth` float32 [1, H, W]    — relative *inverse* depth: larger = nearer
 *
 * The result is flipped and min-max normalised so 0 is the nearest part of the photo and
 * 1 the farthest (what `DepthMask.range` expects), then resized to the photo's size.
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

const MODEL_ID = 'depth-anything-v2-small';
const INPUT_NAME = 'pixel_values';
const OUTPUT_NAME = 'predicted_depth';
const PATCH = 14;
/** Longest side fed to the model: the model's reference size (37 patches). */
const LONG_EDGE = 518;

export interface DepthResult {
  /** Length width*height, 0 = nearest, 1 = farthest. */
  depth: Float32Array;
  width: number;
  height: number;
}

/** The model input size for a photo: long edge about 518, both sides multiples of 14. */
export function depthInputSize(width: number, height: number): { w: number; h: number } {
  const scale = LONG_EDGE / Math.max(width, height);
  const snap = (side: number) => Math.max(PATCH, Math.round((side * scale) / PATCH) * PATCH);
  return { w: snap(width), h: snap(height) };
}

/**
 * Relative depth for the given RGBA pixels.
 *
 * @throws {ModelNotAvailableError} The model file is missing or could not be fetched.
 * @throws {ModelIntegrityError} The model does not match its checksum.
 */
export async function aiDepth(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): Promise<DepthResult> {
  const { w, h } = depthInputSize(width, height);
  const input = rgbaToNormalizedChw(pixels, width, height, w, h, IMAGENET_MEAN, IMAGENET_STD);
  let outputs: ort.InferenceSession.OnnxValueMapType;
  try {
    outputs = await runInference(MODEL_ID, {
      [INPUT_NAME]: float32Tensor(input, [1, 3, h, w]),
    });
  } catch (error) {
    if (error instanceof ModelNotAvailableError || error instanceof ModelIntegrityError)
      throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`AI depth inference failed: ${reason}`);
  }
  const output = outputs[OUTPUT_NAME] as ort.Tensor | undefined;
  if (!output) throw new Error(`aiDepth: unexpected model output (missing "${OUTPUT_NAME}")`);

  // Output is [1, H', W'] (H', W' are the input rounded down to a multiple of 14).
  const [outH, outW] = output.dims.slice(-2) as [number, number];
  const near = minMaxNormalize(output.data as Float32Array);
  const depth = near.map((v) => 1 - v); // larger model value = nearer, so flip: 0 = near
  return { depth: resizePlane(depth, outW, outH, width, height), width, height };
}
