// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest';

const { mockRun, mockCreate } = vi.hoisted(() => {
  const mockRun = vi.fn().mockResolvedValue({ output: 'mock-result' });
  const mockCreate = vi.fn().mockResolvedValue({ run: mockRun });
  return { mockRun, mockCreate };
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

import { clearSessionCache, float32Tensor, loadSession, runInference } from '@/ai/inferenceWorker';

describe('inferenceWorker', () => {
  afterEach(() => {
    clearSessionCache();
    mockCreate.mockClear();
    mockRun.mockClear();
  });

  test('loadSession creates a session and caches it', async () => {
    const s1 = await loadSession('/models/test.onnx');
    const s2 = await loadSession('/models/test.onnx');
    expect(s1).toBe(s2);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test('different paths get different sessions', async () => {
    await loadSession('/models/a.onnx');
    await loadSession('/models/b.onnx');
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  test('runInference calls session.run with feeds', async () => {
    const tensor = float32Tensor([1, 2, 3], [1, 3]);
    await runInference('/models/test.onnx', { input: tensor });
    expect(mockRun).toHaveBeenCalledWith({ input: tensor });
  });

  test('float32Tensor wraps number[] in Float32Array', () => {
    const t = float32Tensor([0.5, 1.0], [1, 2]);
    expect(t.data).toBeInstanceOf(Float32Array);
    expect(t.dims).toEqual([1, 2]);
  });
});
