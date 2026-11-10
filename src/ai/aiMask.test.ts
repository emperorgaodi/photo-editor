// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRun } = vi.hoisted(() => ({ mockRun: vi.fn() }));
vi.mock('@/ai/inferenceWorker', () => ({
  runInference: mockRun,
  float32Tensor: (data: Float32Array, dims: number[]) => ({ data, dims }),
}));
vi.mock('onnxruntime-web', () => ({}));

import { aiMask } from '@/ai/aiMask';
import { ModelNotAvailableError } from '@/ai/models';

type Feeds = Record<string, { data: Float32Array; dims: number[] }>;

/** A model output: the left half of the frame scores `low`, the right half `high`. */
function output(low: number, high: number) {
  const data = new Float32Array(320 * 320);
  for (let y = 0; y < 320; y++) {
    for (let x = 0; x < 320; x++) data[y * 320 + x] = x < 160 ? low : high;
  }
  return { '1959': { data, dims: [1, 1, 320, 320] } };
}

const photo = (w: number, h: number) => new Uint8ClampedArray(w * h * 4).fill(128);

beforeEach(() => {
  mockRun.mockReset();
});

describe('aiMask', () => {
  it('feeds the model a 1x3x320x320 ImageNet-normalised input named input.1', async () => {
    mockRun.mockResolvedValue(output(0, 1));
    await aiMask(photo(40, 20), 40, 20);
    const feeds = mockRun.mock.calls[0]![1] as Feeds;
    expect(mockRun.mock.calls[0]![0]).toBe('u2netp');
    expect(feeds['input.1']!.dims).toEqual([1, 3, 320, 320]);
    expect(feeds['input.1']!.data[0]).toBeCloseTo((128 / 255 - 0.485) / 0.229, 4);
  });

  it('returns a mask at the photo size, high where the model said subject', async () => {
    mockRun.mockResolvedValue(output(0, 1));
    const { mask, width, height } = await aiMask(photo(40, 20), 40, 20);
    expect([width, height, mask.length]).toEqual([40, 20, 800]);
    expect(mask[5]).toBeLessThan(0.05);
    expect(mask[34]).toBeGreaterThan(0.95);
  });

  it('min-max normalises a faint result so the subject reaches full strength', async () => {
    mockRun.mockResolvedValue(output(0.1, 0.4));
    const { mask } = await aiMask(photo(40, 20), 40, 20);
    expect(mask[34]).toBeCloseTo(1, 2);
    expect(mask[5]).toBeCloseTo(0, 2);
  });

  it('squashes raw logits when the output falls outside 0..1', async () => {
    mockRun.mockResolvedValue(output(-8, 8));
    const { mask } = await aiMask(photo(40, 20), 40, 20);
    expect(mask[34]).toBeGreaterThan(0.95);
    expect(mask[5]).toBeLessThan(0.05);
  });

  it('lets a missing model through as ModelNotAvailableError', async () => {
    mockRun.mockImplementation(async () => {
      throw new ModelNotAvailableError('gone');
    });
    const caught = await aiMask(photo(8, 8), 8, 8).catch((e: unknown) => e);
    expect(caught).toBeInstanceOf(ModelNotAvailableError);
  });

  it('wraps other inference failures and rejects an output without the fused map', async () => {
    mockRun.mockRejectedValueOnce(new Error('boom'));
    await expect(aiMask(photo(8, 8), 8, 8)).rejects.toThrow(/inference failed: boom/);
    mockRun.mockResolvedValueOnce({});
    await expect(aiMask(photo(8, 8), 8, 8)).rejects.toThrow(/missing "1959"/);
  });
});
