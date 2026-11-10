// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRun } = vi.hoisted(() => ({ mockRun: vi.fn() }));
vi.mock('@/ai/inferenceWorker', () => ({
  runInference: mockRun,
  float32Tensor: (data: Float32Array, dims: number[]) => ({ data, dims }),
}));
vi.mock('onnxruntime-web', () => ({}));

import { aiDepth, depthInputSize } from '@/ai/aiDepth';
import { ModelNotAvailableError } from '@/ai/models';

/** A model output [1, h, w]: the right half is "near" (large values), the left half far. */
function output(h: number, w: number, far = 1, near = 9) {
  const data = new Float32Array(h * w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = x < w / 2 ? far : near;
  return { predicted_depth: { data, dims: [1, h, w] } };
}

const photo = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(100);

beforeEach(() => {
  mockRun.mockReset();
});

describe('depthInputSize', () => {
  it('scales the long edge to about 518 with both sides multiples of 14', () => {
    expect(depthInputSize(512, 512)).toEqual({ w: 518, h: 518 });
    const wide = depthInputSize(512, 288);
    expect(wide.w).toBe(518);
    expect(wide.h % 14).toBe(0);
    expect(Math.abs(wide.h / wide.w - 288 / 512)).toBeLessThan(0.03);
  });
  it('never returns a side smaller than one patch', () => {
    expect(depthInputSize(1000, 2).h).toBe(14);
  });
});

describe('aiDepth', () => {
  it('feeds pixel_values at a multiple-of-14 size', async () => {
    mockRun.mockResolvedValue(output(28, 28));
    await aiDepth(photo(60, 30), 60, 30);
    const feeds = mockRun.mock.calls[0]![1] as Record<string, { dims: number[] }>;
    expect(mockRun.mock.calls[0]![0]).toBe('depth-anything-v2-small');
    const [, c, h, w] = feeds.pixel_values!.dims;
    expect([c, h! % 14, w! % 14]).toEqual([3, 0, 0]);
  });

  it('puts 0 on the nearest area and 1 on the farthest, at the photo size', async () => {
    mockRun.mockResolvedValue(output(28, 28)); // right half near
    const { depth, width, height } = await aiDepth(photo(40, 20), 40, 20);
    expect([width, height, depth.length]).toEqual([40, 20, 800]);
    expect(depth[34]).toBeLessThan(0.05); // right = near = 0
    expect(depth[5]).toBeGreaterThan(0.95); // left = far = 1
  });

  it('spreads a narrow range of model values over the full 0..1', async () => {
    mockRun.mockResolvedValue(output(28, 28, 4, 5));
    const { depth } = await aiDepth(photo(40, 20), 40, 20);
    expect(depth[34]).toBeCloseTo(0, 2);
    expect(depth[5]).toBeCloseTo(1, 2);
  });

  it('lets a missing model through as ModelNotAvailableError', async () => {
    mockRun.mockImplementation(async () => {
      throw new ModelNotAvailableError('gone');
    });
    const caught = await aiDepth(photo(8, 8), 8, 8).catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(ModelNotAvailableError);
  });

  it('wraps other failures and rejects an output without the depth tensor', async () => {
    mockRun.mockRejectedValueOnce(new Error('boom'));
    await expect(aiDepth(photo(8, 8), 8, 8)).rejects.toThrow(/inference failed: boom/);
    mockRun.mockResolvedValueOnce({});
    await expect(aiDepth(photo(8, 8), 8, 8)).rejects.toThrow(/missing "predicted_depth"/);
  });
});
