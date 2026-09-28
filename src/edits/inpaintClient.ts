/**
 * Main-thread client for the content-aware fill worker. One-shot: fills are
 * infrequent, so it spins a worker per call and terminates it when done, keeping
 * the PatchMatch work off the UI thread. The image buffer is transferred both
 * ways to avoid copies.
 */
import type { InpaintOptions, InpaintMask } from '@/edits/inpaint';
import type { InpaintRequest, InpaintResponse } from '@/workers/inpaint.worker';

let nextId = 0;

/**
 * Runs content-aware fill for `image`'s masked region in a worker and resolves
 * with a new `ImageData`. Rejects if the worker errors. Transfers the pixel
 * buffer to the worker, so `image` must not be reused by the caller afterwards.
 */
export function inpaintInWorker(
  image: ImageData,
  mask: InpaintMask,
  options?: InpaintOptions,
): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/inpaint.worker.ts', import.meta.url), {
      type: 'module',
    });
    const id = nextId++;
    worker.onmessage = (event: MessageEvent<InpaintResponse>) => {
      const { data, width, height } = event.data;
      worker.terminate();
      resolve(new ImageData(data, width, height));
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || 'Content-aware fill failed.'));
    };
    const request: InpaintRequest = {
      id,
      width: image.width,
      height: image.height,
      data: image.data,
      mask,
      ...(options ? { options } : {}),
    };
    worker.postMessage(request, [image.data.buffer]);
  });
}
