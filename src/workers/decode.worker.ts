/**
 * Decode worker entry point.
 *
 * Deliberately thin: the logic lives in `io/decodeImage.ts` so it can be tested
 * without a worker. This file only moves messages, and transfers the bitmap back
 * to the main thread rather than copying it.
 */
import { decodeImage, type DecodeDeps } from '@/io/decodeImage';
import type { DecodeRequest, DecodeResponse } from '@/io/decoder';

// Wrapped rather than passed directly: calling a Web API global with a
// different `this` throws "Illegal invocation".
const deps: DecodeDeps = {
  createImageBitmap: (image, options) => createImageBitmap(image, options),
};

async function respond({ id, file }: DecodeRequest): Promise<void> {
  const result = await decodeImage(file, deps);
  const response: DecodeResponse = { id, ...result };
  try {
    postMessage(response, { transfer: result.ok ? [result.image.bitmap] : [] });
  } catch (error) {
    if (result.ok) result.image.bitmap.close();
    throw error;
  }
}

addEventListener('message', (event: MessageEvent<DecodeRequest>) => {
  const { id } = event.data;
  // Anything unexpected must still answer the request; an unhandled rejection
  // here would not reach the main thread and the caller's promise would hang.
  respond(event.data).catch(() => {
    const response: DecodeResponse = {
      id,
      ok: false,
      code: 'worker-failed',
      message: 'The image decoder hit an internal error.',
    };
    postMessage(response);
  });
});
