// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockRun } = vi.hoisted(() => ({ mockRun: vi.fn() }));
vi.mock('@/ai/inferenceWorker', () => ({
  runInference: mockRun,
  uint8Tensor: (data: Uint8Array, dims: number[]) => ({ data, dims }),
}));
vi.mock('onnxruntime-web', () => ({}));

import { aiInpaint, HOLE_VALUE } from '@/ai/aiInpaint';
import { ModelNotAvailableError } from '@/ai/models';

type Feeds = Record<string, { data: Uint8Array; dims: number[] }>;

function image(w: number, h: number) {
  const img = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
  for (let i = 0; i < w * h; i++) img.data.set([10 + i, 20, 30, 255], i * 4);
  return img as unknown as ImageData;
}

beforeEach(() => {
  mockRun.mockReset();
  // ImageData is a browser class; stand in a minimal one for node.
  vi.stubGlobal(
    'ImageData',
    class {
      data: Uint8ClampedArray;
      constructor(
        public width: number,
        public height: number,
      ) {
        this.data = new Uint8ClampedArray(width * height * 4);
      }
    },
  );
});

describe('aiInpaint', () => {
  it('feeds planar RGB bytes and a mask whose hole is HOLE_VALUE', async () => {
    mockRun.mockResolvedValue({ result: { data: new Uint8Array(3 * 6) } });
    const mask = new Uint8Array([0, 1, 0, 0, 0, 1]);
    await aiInpaint(image(3, 2), mask);
    const feeds = mockRun.mock.calls[0]![1] as Feeds;
    expect(mockRun.mock.calls[0]![0]).toBe('migan');
    expect(feeds.image!.dims).toEqual([1, 3, 2, 3]);
    expect(Array.from(feeds.image!.data.slice(0, 3))).toEqual([10, 11, 12]); // R plane
    expect(Array.from(feeds.image!.data.slice(6, 9))).toEqual([20, 20, 20]); // G plane
    expect(feeds.mask!.dims).toEqual([1, 1, 2, 3]);
    expect(Array.from(feeds.mask!.data)).toEqual(
      [0, 1, 0, 0, 0, 1].map((m) => (m ? HOLE_VALUE : 255 - HOLE_VALUE)),
    );
  });

  it('turns the planar result back into opaque RGBA', async () => {
    const result = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    mockRun.mockResolvedValue({ result: { data: result } });
    const out = await aiInpaint(image(3, 2), new Uint8Array(6));
    expect(Array.from(out.data.slice(0, 8))).toEqual([1, 7, 13, 255, 2, 8, 14, 255]);
  });

  it('lets a missing model through, wraps other failures, rejects a short output', async () => {
    mockRun.mockImplementationOnce(async () => {
      throw new ModelNotAvailableError('gone');
    });
    await expect(aiInpaint(image(2, 2), new Uint8Array(4))).rejects.toBeInstanceOf(
      ModelNotAvailableError,
    );
    mockRun.mockRejectedValueOnce(new Error('boom'));
    await expect(aiInpaint(image(2, 2), new Uint8Array(4))).rejects.toThrow(/inpaint failed: boom/);
    mockRun.mockResolvedValueOnce({ result: { data: new Uint8Array(3) } });
    await expect(aiInpaint(image(2, 2), new Uint8Array(4))).rejects.toThrow(/smaller image/);
    mockRun.mockResolvedValueOnce({});
    await expect(aiInpaint(image(2, 2), new Uint8Array(4))).rejects.toThrow(/missing "result"/);
  });
});
