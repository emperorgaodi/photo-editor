/**
 * AI inpainting: runs the bundled MI-GAN model (issue #187).
 *
 * Model contract (verified, see public/models/MODELS.md):
 *   Inputs  `image` uint8 [1, 3, H, W] (RGB, 0..255) and `mask` uint8 [1, 1, H, W]
 *   Output  `result` uint8 [1, 3, H, W] — the image with the hole filled in
 *
 * The caller passes a window (already cropped and no larger than `MAX_EDGE`); this
 * only converts between RGBA `ImageData` and the model's planar bytes.
 */
import type * as ort from 'onnxruntime-web';
import { runInference, uint8Tensor } from '@/ai/inferenceWorker';
import { ModelIntegrityError, ModelNotAvailableError } from '@/ai/models';

export { ModelNotAvailableError } from '@/ai/models';

const MODEL_ID = 'migan';
/** Largest window edge the model is run at (speed and memory). */
export const MAX_EDGE = 512;
/** The mask byte the model reads as "fill this pixel"; the rest of the mask is the opposite. */
export const HOLE_VALUE = 0;

/**
 * Fills the masked pixels of `image` (mask: one byte per pixel, non-zero = fill) and
 * returns the whole image, opaque.
 *
 * @throws {ModelNotAvailableError} The model file is missing or could not be fetched.
 * @throws {ModelIntegrityError} The model does not match its checksum.
 */
export async function aiInpaint(image: ImageData, mask: Uint8Array): Promise<ImageData> {
  const { width, height } = image;
  const area = width * height;
  const planar = new Uint8Array(3 * area);
  const modelMask = new Uint8Array(area);
  for (let i = 0; i < area; i++) {
    planar[i] = image.data[i * 4]!;
    planar[area + i] = image.data[i * 4 + 1]!;
    planar[2 * area + i] = image.data[i * 4 + 2]!;
    modelMask[i] = mask[i] ? HOLE_VALUE : 255 - HOLE_VALUE;
  }

  let outputs: ort.InferenceSession.OnnxValueMapType;
  try {
    outputs = await runInference(MODEL_ID, {
      image: uint8Tensor(planar, [1, 3, height, width]),
      mask: uint8Tensor(modelMask, [1, 1, height, width]),
    });
  } catch (error) {
    if (error instanceof ModelNotAvailableError || error instanceof ModelIntegrityError)
      throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`AI inpaint failed: ${reason}`);
  }
  const result = outputs['result'] as ort.Tensor | undefined;
  if (!result) throw new Error('aiInpaint: unexpected model output (missing "result")');
  const bytes = result.data as Uint8Array;
  if (bytes.length < 3 * area) throw new Error('aiInpaint: the model returned a smaller image');

  const out = new ImageData(width, height);
  for (let i = 0; i < area; i++) {
    out.data[i * 4] = bytes[i]!;
    out.data[i * 4 + 1] = bytes[area + i]!;
    out.data[i * 4 + 2] = bytes[2 * area + i]!;
    out.data[i * 4 + 3] = 255;
  }
  return out;
}
