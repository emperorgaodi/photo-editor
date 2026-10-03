// @vitest-environment node
import { describe, expect, test, vi } from 'vitest';

// Mock libraw-wasm so the test doesn't need a real WASM binary.
vi.mock('libraw-wasm', () => {
  const MockLibRaw = vi.fn().mockImplementation(() => ({
    open: vi.fn().mockResolvedValue(undefined),
    metadata: vi.fn().mockResolvedValue({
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
    }),
    imageData: vi.fn().mockResolvedValue({
      width: 2,
      height: 1,
      colors: 3,
      bits: 16,
      dataSize: 12,
      data: new Uint16Array([100, 200, 300, 400, 500, 600]),
    }),
    dispose: vi.fn(),
  }));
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
    const { default: MockLibRaw } = await import('libraw-wasm');
    (MockLibRaw as ReturnType<typeof vi.fn>).mockImplementationOnce(() => ({
      open: vi.fn().mockResolvedValue(undefined),
      metadata: vi.fn().mockResolvedValue({ camera_make: 'Unknown', camera_model: '' }),
      imageData: vi.fn().mockResolvedValue({
        width: 1,
        height: 1,
        colors: 3,
        bits: 16,
        dataSize: 6,
        data: new Uint16Array([0, 0, 0]),
      }),
      dispose: vi.fn(),
    }));
    const result = await decodeRaw(new ArrayBuffer(8));
    expect(result.colorMatrix).toEqual(new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
  });

  test('rejects when imageData returns nothing', async () => {
    const { default: MockLibRaw } = await import('libraw-wasm');
    (MockLibRaw as ReturnType<typeof vi.fn>).mockImplementationOnce(() => ({
      open: vi.fn().mockResolvedValue(undefined),
      metadata: vi.fn().mockResolvedValue({}),
      imageData: vi.fn().mockResolvedValue(undefined),
      dispose: vi.fn(),
    }));
    await expect(decodeRaw(new ArrayBuffer(8))).rejects.toThrow('libraw-wasm');
  });
});
