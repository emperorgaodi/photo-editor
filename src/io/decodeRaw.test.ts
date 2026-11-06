// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';

// Vitest 5 SSR transforms serialize vi.mock() factories — vi.fn() must be
// referenced via vi.hoisted(), and the exported default must be a real class
// (not a vi.fn() wrapper) so `new LibRaw()` works in the node SSR context.
const mockLibRawState = vi.hoisted(() => ({
  metadata: {
    camera_make: 'Sony',
    camera_model: 'A7R IV',
    color_data: {
      cam_xyz: [
        [0.9, 0.1, 0.0],
        [0.0, 0.8, 0.2],
        [0.1, 0.0, 0.9],
        [0.0, 0.0, 0.0],
      ],
    },
  } as Record<string, unknown> | null,
  imageData: {
    width: 2,
    height: 1,
    colors: 3,
    bits: 16,
    dataSize: 12,
    data: new Uint16Array([100, 200, 300, 400, 500, 600]),
  } as Record<string, unknown> | null | undefined,
}));

vi.mock('libraw-wasm', () => {
  class MockLibRaw {
    open() {
      return Promise.resolve(undefined);
    }
    metadata() {
      return Promise.resolve(mockLibRawState.metadata);
    }
    imageData() {
      return Promise.resolve(mockLibRawState.imageData);
    }
    dispose() {}
  }
  return { default: MockLibRaw };
});

import { decodeRaw } from '@/io/decodeRaw';

describe('decodeRaw', () => {
  test('returns expected shape from mock data', async () => {
    const result = await decodeRaw(new ArrayBuffer(8));
    expect(result.width).toBe(2);
    expect(result.height).toBe(1);
    expect(result.cameraMake).toBe('Sony');
    expect(result.cameraModel).toBe('A7R IV');
    expect(result.pixels).toBeInstanceOf(Uint16Array);
    expect(result.pixels[0]).toBe(100);
  });

  test('extracts 3×3 color matrix from first 3 rows of cam_xyz', async () => {
    const result = await decodeRaw(new ArrayBuffer(8));
    expect(result.colorMatrix).toHaveLength(9);
    expect(result.colorMatrix[0]).toBeCloseTo(0.9);
    expect(result.colorMatrix[4]).toBeCloseTo(0.8);
    expect(result.colorMatrix[8]).toBeCloseTo(0.9);
  });

  test('falls back to identity matrix when no color_data', async () => {
    const prev = mockLibRawState.metadata;
    mockLibRawState.metadata = { camera_make: 'Unknown', camera_model: '' };
    const prevImg = mockLibRawState.imageData;
    mockLibRawState.imageData = {
      width: 1,
      height: 1,
      colors: 3,
      bits: 16,
      dataSize: 6,
      data: new Uint16Array([0, 0, 0]),
    };
    try {
      const result = await decodeRaw(new ArrayBuffer(8));
      expect(result.colorMatrix).toEqual(new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
    } finally {
      mockLibRawState.metadata = prev;
      mockLibRawState.imageData = prevImg;
    }
  });

  test('rejects when imageData returns nothing', async () => {
    const prev = mockLibRawState.imageData;
    mockLibRawState.imageData = undefined;
    try {
      await expect(decodeRaw(new ArrayBuffer(8))).rejects.toThrow('libraw-wasm');
    } finally {
      mockLibRawState.imageData = prev;
    }
  });
});
