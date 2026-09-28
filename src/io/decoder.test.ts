// @vitest-environment node
// These modules never touch the DOM, and Node's Blob/File follow the web spec
// (jsdom's Blob lacks arrayBuffer()), so Node is the closer match to a worker.
import { describe, expect, test, vi } from 'vitest';
import { DecodeError, decodeImage, type DecodeDeps } from '@/io/decodeImage';
import {
  createDecoder,
  defaultPoolSize,
  MAX_POOL_SIZE,
  type DecodeRequest,
  type DecodeResponse,
  type DecodeWorker,
} from '@/io/decoder';

const JPEG_HEADER = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const jpegFile = (name = 'photo.jpg') => new File([JPEG_HEADER], name);
const fileNames = (worker: FakeWorker) => worker.requests.map(({ file }) => (file as File).name);

function fakeBitmap(): ImageBitmap {
  return { width: 6000, height: 4000, close: vi.fn() } as unknown as ImageBitmap;
}

interface FakeWorker extends DecodeWorker {
  requests: DecodeRequest[];
  /** Runs the real decode logic for a queued request and delivers its response. */
  respond(index?: number): Promise<void>;
  crash(): void;
}

/**
 * A worker stand-in that runs the real `decodeImage` in-process but replies only
 * when told to, so each test controls ordering the way real threads would.
 */
function createFakeWorker(deps: DecodeDeps): FakeWorker {
  const worker: FakeWorker = {
    onmessage: null,
    onerror: null,
    requests: [],
    postMessage(request) {
      worker.requests.push(request);
    },
    terminate: vi.fn(),
    async respond(index = 0) {
      const request = worker.requests[index];
      if (!request) throw new Error(`No request at index ${index}`);
      const response: DecodeResponse = {
        id: request.id,
        ...(await decodeImage(request.file, deps)),
      };
      worker.onmessage?.({ data: response } as MessageEvent<DecodeResponse>);
    },
    crash() {
      worker.onerror?.({} as ErrorEvent);
    },
  };
  return worker;
}

function setup(poolSize = 1) {
  const bitmaps: ImageBitmap[] = [];
  const deps: DecodeDeps = {
    createImageBitmap: vi.fn(async () => {
      const bitmap = fakeBitmap();
      bitmaps.push(bitmap);
      return bitmap;
    }),
  };
  const workers: FakeWorker[] = [];
  const createWorker = vi.fn(() => {
    const worker = createFakeWorker(deps);
    workers.push(worker);
    return worker;
  });
  const decoder = createDecoder({ createWorker, poolSize });
  const workerAt = (index: number): FakeWorker => {
    const worker = workers[index];
    if (!worker) throw new Error(`Worker ${index} was never created`);
    return worker;
  };
  return { decoder, workerAt, createWorker, bitmaps };
}

describe('createDecoder', () => {
  test('resolves with the decoded image produced by the worker', async () => {
    const { decoder, workerAt } = setup();

    const decoding = decoder.decode(jpegFile());
    await workerAt(0).respond();

    await expect(decoding).resolves.toMatchObject({ width: 6000, height: 4000, format: 'jpeg' });
  });

  test('rejects with a DecodeError naming the file when the worker reports a failure', async () => {
    const { decoder, workerAt } = setup();

    const decoding = decoder.decode(new File(['plain text'], 'notes.jpg'));
    await workerAt(0).respond();

    const error: unknown = await decoding.catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(DecodeError);
    expect(error).toMatchObject({ code: 'unsupported-format', fileName: 'notes.jpg' });
  });

  test('creates workers lazily, only when there is work', () => {
    const { decoder, createWorker } = setup(4);
    expect(createWorker).not.toHaveBeenCalled();

    void decoder.decode(jpegFile());
    expect(createWorker).toHaveBeenCalledTimes(1);
  });

  test('spreads concurrent decodes across the pool, then reuses idle workers', async () => {
    const { decoder, workerAt, createWorker } = setup(2);

    const first = decoder.decode(jpegFile('a.jpg'));
    const second = decoder.decode(jpegFile('b.jpg'));
    expect(createWorker).toHaveBeenCalledTimes(2);

    await workerAt(0).respond();
    await workerAt(1).respond();
    await Promise.all([first, second]);

    void decoder.decode(jpegFile('c.jpg'));
    expect(createWorker).toHaveBeenCalledTimes(2);
  });

  test('routes each request to the least busy worker', () => {
    const { decoder, workerAt } = setup(2);

    void decoder.decode(jpegFile('a.jpg'));
    void decoder.decode(jpegFile('b.jpg'));
    void decoder.decode(jpegFile('c.jpg'));

    expect(fileNames(workerAt(0))).toEqual(['a.jpg', 'c.jpg']);
    expect(fileNames(workerAt(1))).toEqual(['b.jpg']);
  });

  test('matches responses to requests even when they return out of order', async () => {
    const { decoder, workerAt } = setup(1);

    const good = decoder.decode(jpegFile('good.jpg'));
    const bad = decoder.decode(new File(['nope'], 'bad.jpg'));
    await workerAt(0).respond(1);
    await workerAt(0).respond(0);

    await expect(good).resolves.toMatchObject({ format: 'jpeg' });
    await expect(bad).rejects.toMatchObject({ fileName: 'bad.jpg' });
  });

  describe('cancellation', () => {
    test('rejects immediately, without contacting a worker, if already aborted', async () => {
      const { decoder, createWorker } = setup();
      const controller = new AbortController();
      controller.abort();

      await expect(decoder.decode(jpegFile(), controller.signal)).rejects.toMatchObject({
        code: 'aborted',
      });
      expect(createWorker).not.toHaveBeenCalled();
    });

    test('rejects on abort and frees the bitmap that arrives afterwards', async () => {
      const { decoder, workerAt, bitmaps } = setup();
      const controller = new AbortController();

      const decoding = decoder.decode(jpegFile('slow.jpg'), controller.signal);
      controller.abort();
      await expect(decoding).rejects.toMatchObject({ code: 'aborted', fileName: 'slow.jpg' });

      await workerAt(0).respond();
      expect(bitmaps[0]?.close).toHaveBeenCalledOnce();
    });

    test('ignores an abort that happens after the decode has finished', async () => {
      const { decoder, workerAt } = setup();
      const controller = new AbortController();

      const decoding = decoder.decode(jpegFile(), controller.signal);
      await workerAt(0).respond();
      const image = await decoding;
      controller.abort();

      expect(image.bitmap.close).not.toHaveBeenCalled();
    });
  });

  describe('worker crashes', () => {
    test('rejects every decode that was running on the crashed worker', async () => {
      const { decoder, workerAt } = setup(1);

      const first = decoder.decode(jpegFile('a.jpg'));
      const second = decoder.decode(jpegFile('b.jpg'));
      workerAt(0).crash();

      await expect(first).rejects.toMatchObject({ code: 'worker-failed', fileName: 'a.jpg' });
      await expect(second).rejects.toMatchObject({ code: 'worker-failed', fileName: 'b.jpg' });
      expect(workerAt(0).terminate).toHaveBeenCalled();
    });

    test('leaves decodes on healthy workers untouched', async () => {
      const { decoder, workerAt } = setup(2);

      const onCrashed = decoder.decode(jpegFile('a.jpg'));
      const onHealthy = decoder.decode(jpegFile('b.jpg'));
      workerAt(0).crash();
      await workerAt(1).respond();

      await expect(onCrashed).rejects.toMatchObject({ code: 'worker-failed' });
      await expect(onHealthy).resolves.toMatchObject({ format: 'jpeg' });
    });

    test('replaces the crashed worker on the next request', async () => {
      const { decoder, workerAt, createWorker } = setup(1);

      decoder.decode(jpegFile()).catch(() => {});
      workerAt(0).crash();

      const retry = decoder.decode(jpegFile());
      expect(createWorker).toHaveBeenCalledTimes(2);
      await workerAt(1).respond();
      await expect(retry).resolves.toMatchObject({ format: 'jpeg' });
    });
  });

  describe('dispose', () => {
    test('terminates workers and rejects outstanding decodes as aborted', async () => {
      const { decoder, workerAt } = setup(1);

      const decoding = decoder.decode(jpegFile('pending.jpg'));
      decoder.dispose();

      await expect(decoding).rejects.toMatchObject({ code: 'aborted', fileName: 'pending.jpg' });
      expect(workerAt(0).terminate).toHaveBeenCalled();
    });

    test('refuses new work afterwards', async () => {
      const { decoder } = setup();
      decoder.dispose();

      await expect(decoder.decode(jpegFile())).rejects.toThrow('Decoder has been disposed.');
    });

    test('is safe to call twice', () => {
      const { decoder } = setup();
      decoder.dispose();
      expect(() => decoder.dispose()).not.toThrow();
    });
  });
});

describe('defaultPoolSize', () => {
  test('leaves one core for the main thread', () => {
    expect(defaultPoolSize(4)).toBe(3);
  });

  test('never drops below one worker', () => {
    expect(defaultPoolSize(1)).toBe(1);
    expect(defaultPoolSize(0)).toBe(1);
  });

  test('caps the pool to bound memory use', () => {
    expect(defaultPoolSize(32)).toBe(MAX_POOL_SIZE);
  });

  test('assumes a modest machine when the core count is unknown', () => {
    expect(defaultPoolSize(undefined)).toBe(1);
  });
});
