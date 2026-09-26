/**
 * Content-aware fill worker. Keeps the PatchMatch work (which can take a second
 * on a big region) off the main thread. Thin: the logic lives in `edits/inpaint`.
 */
import { inpaint, type InpaintOptions } from '@/edits/inpaint';

/** Request posted to the worker. */
export interface InpaintRequest {
  id: number;
  width: number;
  height: number;
  /** RGBA pixels of the image to fill. */
  data: Uint8ClampedArray<ArrayBuffer>;
  /** 1 = hole, length width*height. */
  mask: Uint8Array;
  options?: InpaintOptions;
}

/** Response posted back. */
export interface InpaintResponse {
  id: number;
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

addEventListener('message', (event: MessageEvent<InpaintRequest>) => {
  const { id, width, height, data, mask, options } = event.data;
  const result = inpaint(new ImageData(data, width, height), mask, options);
  const response: InpaintResponse = { id, width, height, data: result.data };
  postMessage(response, { transfer: [result.data.buffer] });
});
