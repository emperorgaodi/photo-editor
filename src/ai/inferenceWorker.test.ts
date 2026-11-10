// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest';

const { mockRun, mockCreate, mockEnsure } = vi.hoisted(() => {
  const mockRun = vi.fn().mockResolvedValue({ output: 'mock-result' });
  const mockCreate = vi.fn().mockResolvedValue({ run: mockRun });
  const mockEnsure = vi.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
  return { mockRun, mockCreate, mockEnsure };
});

vi.mock('onnxruntime-web', () => ({
  env: { wasm: {} },
  InferenceSession: { create: mockCreate },
  Tensor: class {
    type: string;
    data: Float32Array;
    dims: number[];
    constructor(type: string, data: Float32Array, dims: number[]) {
      this.type = type;
      this.data = data;
      this.dims = dims;
    }
  },
}));

vi.mock('@/ai/models', () => ({ ensureModel: mockEnsure }));

import * as ort from 'onnxruntime-web';
import { clearSessionCache, float32Tensor, loadSession, runInference } from '@/ai/inferenceWorker';

describe('inferenceWorker', () => {
  afterEach(() => {
    clearSessionCache();
    mockCreate.mockClear();
    mockRun.mockClear();
    mockEnsure.mockClear();
    mockEnsure.mockResolvedValue(new Uint8Array([1, 2, 3]));
    mockCreate.mockResolvedValue({ run: mockRun });
  });

  test('runs WASM inference off the main thread', () => {
    expect((ort.env.wasm as { proxy?: boolean }).proxy).toBe(true);
  });

  test('uses a single WASM thread (the thread pool hangs in the production build)', () => {
    expect((ort.env.wasm as { numThreads?: number }).numThreads).toBe(1);
  });

  test('loadSession builds a session from the model bytes and caches it by id', async () => {
    const s1 = await loadSession('test');
    const s2 = await loadSession('test');
    expect(s1).toBe(s2);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockEnsure).toHaveBeenCalledWith('test', undefined);
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const [bytes] = mockCreate.mock.calls[0]!;
    expect(Array.from(bytes as Uint8Array)).toEqual([1, 2, 3]);
  });

  test('different models get different sessions', async () => {
    await loadSession('a');
    await loadSession('b');
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('passes download progress through to the model loader', async () => {
    const onProgress = vi.fn();
    await loadSession('test', onProgress);
    expect(mockEnsure).toHaveBeenCalledWith('test', onProgress);
  });

  test('falls back to WASM when the WebGPU session cannot be created', async () => {
    mockCreate
      .mockRejectedValueOnce(new Error('no webgpu'))
      .mockResolvedValueOnce({ run: mockRun });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await loadSession('test');
    warn.mockRestore();
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate.mock.calls[1]![1]).toMatchObject({ executionProviders: ['wasm'] });
    // The fallback still has intact bytes even if the first attempt consumed its copy.
    expect(Array.from(mockCreate.mock.calls[1]![0] as Uint8Array)).toEqual([1, 2, 3]);
  });

  test('a failed load is not remembered, so it can succeed later', async () => {
    mockEnsure.mockRejectedValueOnce(new Error('model missing'));
    await expect(loadSession('test')).rejects.toThrow('model missing');
    await expect(loadSession('test')).resolves.toBeDefined();
    expect(mockEnsure).toHaveBeenCalledTimes(2);
  });

  test('runInference calls session.run with feeds', async () => {
    const tensor = float32Tensor([1, 2, 3], [1, 3]);
    await runInference('test', { input: tensor });
    expect(mockRun).toHaveBeenCalledWith({ input: expect.objectContaining({ dims: [1, 3] }) });
  });

  test('retries on WASM when a WebGPU session builds but fails to run', async () => {
    const gpuRun = vi.fn().mockRejectedValue(new Error('ceil_mode not implemented'));
    mockCreate.mockResolvedValueOnce({ run: gpuRun }).mockResolvedValueOnce({ run: mockRun });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tensor = float32Tensor([1], [1]);
    const out = await runInference('gpu-fails', { input: tensor });
    warn.mockRestore();
    expect(out).toEqual({ output: 'mock-result' });
    expect(mockCreate.mock.calls[1]![1]).toMatchObject({ executionProviders: ['wasm'] });
    // Remembered: the next run goes straight to the WASM session, without another rebuild.
    await runInference('gpu-fails', { input: tensor });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('a run that fails on WASM too is reported, not retried forever', async () => {
    const failing = vi.fn().mockRejectedValue(new Error('bad input'));
    mockCreate.mockResolvedValue({ run: failing });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(runInference('always-fails', {})).rejects.toThrow('bad input');
    warn.mockRestore();
    expect(failing).toHaveBeenCalledTimes(2); // one GPU attempt, one WASM attempt
  });

  test('float32Tensor wraps number[] in Float32Array', () => {
    const t = float32Tensor([0.5, 1.0], [1, 2]);
    expect(t.data).toBeInstanceOf(Float32Array);
    expect(t.dims).toEqual([1, 2]);
  });
});
