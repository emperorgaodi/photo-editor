/**
 * Main-thread client for the decode worker pool.
 *
 * Owns a small pool of workers, created lazily, and routes each request to the
 * least busy one. Every outstanding promise is settled on success, failure,
 * cancellation, worker crash or disposal, so no caller can hang forever.
 */
import { DecodeError, type DecodedImage, type DecodeResult } from '@/io/decodeImage';

/** Message sent to a decode worker. */
export interface DecodeRequest {
  id: number;
  file: Blob;
  /** LibRaw demosaic algorithm passed through to `decodeRaw`. Only used for 'raw' strategy files. */
  userQual?: number;
}

/** Message a decode worker sends back: the result, tagged with its request id. */
export type DecodeResponse = DecodeResult & { id: number };

/** The part of the `Worker` API the pool relies on — the seam tests replace. */
export interface DecodeWorker {
  onmessage: ((event: MessageEvent<DecodeResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(message: DecodeRequest): void;
  terminate(): void;
}

export interface DecoderOptions {
  /** Creates one worker. Defaults to the real decode worker. */
  createWorker?: () => DecodeWorker;
  /** Number of workers in the pool. Defaults to {@link defaultPoolSize}. */
  poolSize?: number;
}

export interface Decoder {
  /**
   * Decodes one file off the main thread.
   *
   * @param file The image file.
   * @param signal Aborting rejects the promise and discards the result.
   * @returns The decoded, upright image. The caller owns `bitmap` and must `close()` it.
   * @throws {DecodeError} When the file is unsupported, too large or corrupt,
   *   the decode is cancelled, or the worker crashes.
   * @throws {Error} When called after {@link Decoder.dispose}.
   */
  decode(file: File, signal?: AbortSignal, userQual?: number): Promise<DecodedImage>;

  /** Terminates every worker and rejects all outstanding decodes as aborted. */
  dispose(): void;
}

/**
 * Upper bound on concurrent decodes. Each in-flight 24 MP decode holds about
 * 100 MB, so more workers mostly buy memory spikes rather than throughput.
 */
export const MAX_POOL_SIZE = 4;

/**
 * Pool size for a machine: one worker per core, minus one for the main thread,
 * between 1 and {@link MAX_POOL_SIZE}.
 *
 * @param hardwareConcurrency Logical core count, or `undefined` when the
 *   browser does not report one. Deliberately not a default parameter: passing
 *   `undefined` to a default parameter silently substitutes the default.
 */
export function defaultPoolSize(hardwareConcurrency: number | undefined): number {
  const available = (hardwareConcurrency ?? 2) - 1;
  return Math.min(MAX_POOL_SIZE, Math.max(1, available));
}

interface WorkerSlot {
  worker: DecodeWorker | null;
  inFlight: number;
}

interface PendingDecode {
  fileName: string;
  slot: WorkerSlot;
  resolve: (image: DecodedImage) => void;
  reject: (error: DecodeError) => void;
  detachAbort: () => void;
}

function createDefaultWorker(): DecodeWorker {
  // Vite detects this exact `new Worker(new URL(...))` shape and bundles the worker.
  return new Worker(new URL('../workers/decode.worker.ts', import.meta.url), {
    type: 'module',
    name: 'decode',
  });
}

function abortedError(fileName: string): DecodeError {
  return new DecodeError('aborted', fileName, 'Decoding was cancelled.');
}

/**
 * Creates a decoder backed by a pool of workers.
 *
 * @param options Worker factory and pool size, both optional.
 * @returns A {@link Decoder}. Call `dispose()` when it is no longer needed.
 */
export function createDecoder(options: DecoderOptions = {}): Decoder {
  const createWorker = options.createWorker ?? createDefaultWorker;
  const poolSize = Math.max(
    1,
    options.poolSize ?? defaultPoolSize(globalThis.navigator?.hardwareConcurrency),
  );
  const slots: WorkerSlot[] = Array.from({ length: poolSize }, () => ({
    worker: null,
    inFlight: 0,
  }));
  const pending = new Map<number, PendingDecode>();
  let nextId = 1;
  let isDisposed = false;

  /** Removes and returns a pending decode, detaching its abort listener. */
  function takePending(id: number): PendingDecode | undefined {
    const entry = pending.get(id);
    if (!entry) return undefined;
    pending.delete(id);
    entry.detachAbort();
    return entry;
  }

  function handleResponse(slot: WorkerSlot, response: DecodeResponse): void {
    slot.inFlight = Math.max(0, slot.inFlight - 1);
    const entry = takePending(response.id);
    if (!entry) {
      // Cancelled while decoding: nobody will ever own this bitmap, so free it now.
      if (response.ok) response.image.bitmap.close();
      return;
    }
    if (response.ok) entry.resolve(response.image);
    else entry.reject(new DecodeError(response.code, entry.fileName, response.message));
  }

  function handleCrash(slot: WorkerSlot): void {
    slot.worker?.terminate();
    slot.worker = null; // Recreated on the next request routed to this slot.
    slot.inFlight = 0;
    for (const [id, entry] of pending) {
      if (entry.slot !== slot) continue;
      const message = 'The image decoder stopped unexpectedly.';
      takePending(id)?.reject(new DecodeError('worker-failed', entry.fileName, message));
    }
  }

  function workerFor(slot: WorkerSlot): DecodeWorker {
    if (slot.worker) return slot.worker;
    const worker = createWorker();
    worker.onmessage = (event) => handleResponse(slot, event.data);
    worker.onerror = () => handleCrash(slot);
    slot.worker = worker;
    return worker;
  }

  function leastBusySlot(): WorkerSlot {
    return slots.reduce((best, slot) => (slot.inFlight < best.inFlight ? slot : best));
  }

  function decode(file: File, signal?: AbortSignal, userQual?: number): Promise<DecodedImage> {
    if (isDisposed) return Promise.reject(new Error('Decoder has been disposed.'));
    if (signal?.aborted) return Promise.reject(abortedError(file.name));

    const slot = leastBusySlot();
    const worker = workerFor(slot);
    const id = nextId++;

    return new Promise<DecodedImage>((resolve, reject) => {
      const onAbort = () => takePending(id)?.reject(abortedError(file.name));
      signal?.addEventListener('abort', onAbort, { once: true });
      const detachAbort = () => signal?.removeEventListener('abort', onAbort);
      pending.set(id, { fileName: file.name, slot, resolve, reject, detachAbort });
      slot.inFlight += 1;
      worker.postMessage({ id, file, userQual });
    });
  }

  function dispose(): void {
    if (isDisposed) return;
    isDisposed = true;
    for (const slot of slots) {
      slot.worker?.terminate();
      slot.worker = null;
      slot.inFlight = 0;
    }
    for (const id of [...pending.keys()]) {
      const entry = takePending(id);
      entry?.reject(abortedError(entry.fileName));
    }
  }

  return { decode, dispose };
}

/** Two at a time: a RAW decode can hold several hundred MB. */
const BACKGROUND_POOL_SIZE = 2;
let backgroundDecoder: Decoder | null = null;

/**
 * Decodes a photo for work that is not the open photo (thumbnails, batch export, face
 * detection), handling every format the editor can open.
 *
 * @param name The photo's file name; stored originals can lose theirs, and RAW needs it.
 * @returns A bitmap the caller must `close()`.
 * @throws {DecodeError} When the file cannot be decoded.
 */
export async function decodeInBackground(
  blob: Blob,
  name = blob instanceof File ? blob.name : '',
  userQual?: number,
): Promise<ImageBitmap> {
  backgroundDecoder ??= createDecoder({ poolSize: BACKGROUND_POOL_SIZE });
  const { bitmap } = await backgroundDecoder.decode(new File([blob], name), undefined, userQual);
  return bitmap;
}
