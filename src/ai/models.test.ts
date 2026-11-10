// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MODELS,
  ModelIntegrityError,
  ModelNotAvailableError,
  ensureModel,
  type ModelSpec,
} from '@/ai/models';

const BYTES = new Uint8Array(Array.from({ length: 1000 }, (_, i) => i % 251));
const SHA = createHash('sha256').update(BYTES).digest('hex');

const spec = (over: Partial<ModelSpec> = {}): ModelSpec => ({
  id: 'test',
  file: 'test.onnx',
  sizeBytes: BYTES.length,
  sha256: SHA,
  license: 'MIT',
  ...over,
});

/** A fetch that serves `body` in small chunks with the given headers/status. */
function stubFetch(
  body: Uint8Array = BYTES,
  init: { status?: number; type?: string; length?: boolean } = {},
) {
  const fetchMock = vi.fn(async () => {
    const headers: Record<string, string> = {
      'content-type': init.type ?? 'application/octet-stream',
    };
    if (init.length !== false) headers['content-length'] = String(body.length);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < body.length; i += 300) controller.enqueue(body.slice(i, i + 300));
        controller.close();
      },
    });
    return new Response(stream, { status: init.status ?? 200, headers });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** An in-memory Cache Storage; returns the backing map. */
function stubCaches() {
  const store = new Map<string, Response>();
  const cache = {
    match: async (key: string) => store.get(key)?.clone(),
    put: async (key: string, response: Response) => {
      store.set(key, response);
    },
  };
  vi.stubGlobal('caches', { open: async () => cache });
  return store;
}

beforeEach(() => {
  for (const key of Object.keys(MODELS)) delete MODELS[key];
  MODELS.test = spec();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ensureModel', () => {
  it('rejects a model that is not registered', async () => {
    stubFetch();
    await expect(ensureModel('nope')).rejects.toBeInstanceOf(ModelNotAvailableError);
  });

  it('downloads, verifies and returns the bytes, reporting progress', async () => {
    stubFetch();
    stubCaches();
    const progress: Array<[number, number]> = [];
    const bytes = await ensureModel('test', (done, total) => progress.push([done, total]));
    expect(Array.from(bytes)).toEqual(Array.from(BYTES));
    expect(progress.at(-1)).toEqual([1000, 1000]);
    expect(progress.length).toBeGreaterThan(1);
    expect(progress.every(([, total]) => total === 1000)).toBe(true);
  });

  it('rejects a corrupt download and does not cache it', async () => {
    const corrupt = BYTES.slice();
    corrupt[10] = corrupt[10]! ^ 0xff;
    stubFetch(corrupt);
    const store = stubCaches();
    await expect(ensureModel('test')).rejects.toBeInstanceOf(ModelIntegrityError);
    expect(store.size).toBe(0);
  });

  it('treats an HTTP error as not available', async () => {
    stubFetch(new Uint8Array(0), { status: 404 });
    stubCaches();
    await expect(ensureModel('test')).rejects.toBeInstanceOf(ModelNotAvailableError);
  });

  it('treats the HTML app shell (a missing file on a single-page app) as not available', async () => {
    stubFetch(new TextEncoder().encode('<!doctype html><title>app</title>'), {
      type: 'text/html; charset=utf-8',
    });
    stubCaches();
    await expect(ensureModel('test')).rejects.toBeInstanceOf(ModelNotAvailableError);
  });

  it('treats a network failure as not available', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('offline');
      }),
    );
    stubCaches();
    await expect(ensureModel('test')).rejects.toThrow(/offline/);
    await expect(ensureModel('test')).rejects.toBeInstanceOf(ModelNotAvailableError);
  });

  it('serves the second request from Cache Storage without fetching again', async () => {
    const fetchMock = stubFetch();
    const store = stubCaches();
    await ensureModel('test');
    const again = await ensureModel('test');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(Array.from(again)).toEqual(Array.from(BYTES));
    expect([...store.keys()][0]).toContain(SHA); // keyed by checksum
  });

  it('a replaced model (new checksum) does not read the old cache entry', async () => {
    stubFetch();
    stubCaches();
    await ensureModel('test');
    const next = BYTES.slice();
    next[0] = next[0]! ^ 0xff;
    MODELS.test = spec({ sha256: createHash('sha256').update(next).digest('hex') });
    const fetchNext = stubFetch(next); // the same cache stub stays installed globally
    const bytes = await ensureModel('test');
    expect(bytes[0]).toBe(next[0]);
    expect(fetchNext).toHaveBeenCalledTimes(1);
  });

  it('shares one download between concurrent callers', async () => {
    const fetchMock = stubFetch();
    stubCaches();
    const [a, b] = await Promise.all([ensureModel('test'), ensureModel('test')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('works without Cache Storage (it just downloads each time)', async () => {
    const fetchMock = stubFetch();
    vi.stubGlobal('caches', undefined);
    await ensureModel('test');
    await ensureModel('test');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('skips the checksum only while a model is being added (empty sha256)', async () => {
    MODELS.test = spec({ sha256: '' });
    const corrupt = BYTES.slice();
    corrupt[0] = corrupt[0]! ^ 0xff;
    stubFetch(corrupt);
    stubCaches();
    const bytes = await ensureModel('test');
    expect(bytes[0]).toBe(corrupt[0]);
  });

  it('can retry after a failure (the failed attempt is not remembered)', async () => {
    stubFetch(new Uint8Array(0), { status: 503 });
    stubCaches();
    await expect(ensureModel('test')).rejects.toBeInstanceOf(ModelNotAvailableError);
    stubFetch();
    await expect(ensureModel('test')).resolves.toHaveLength(1000);
  });
});
