// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { encodeTiff } from '@/io/tiff-encode';

function makeImageData(
  width: number,
  height: number,
  fill: [number, number, number, number] = [128, 64, 32, 255],
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0];
    data[i + 1] = fill[1];
    data[i + 2] = fill[2];
    data[i + 3] = fill[3];
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData;
}

describe('encodeTiff', () => {
  test('outputs a little-endian TIFF with II marker and magic 42', () => {
    const tiff = encodeTiff(makeImageData(2, 2));
    expect(tiff[0]).toBe(0x49); // 'I'
    expect(tiff[1]).toBe(0x49); // 'I'
    const view = new DataView(tiff.buffer);
    expect(view.getUint16(2, true)).toBe(42);
  });

  test('correct output size for 2×2 image', () => {
    const tiff = encodeTiff(makeImageData(2, 2));
    // Header(8) + IFD count(2) + 12 entries×12(144) + next IFD(4) + BPS(6) + Xres(8) + Yres(8) + pixels(2×2×6=24)
    const expectedSize = 8 + 2 + 144 + 4 + 6 + 8 + 8 + 24;
    expect(tiff.byteLength).toBe(expectedSize);
  });

  test('scales 8-bit values to 16-bit correctly (×257)', () => {
    const tiff = encodeTiff(makeImageData(1, 1, [255, 0, 128, 255]));
    // Pixel data offset = ifdEnd + BPS(6) + Xres(8) + Yres(8)
    const pixelOffset = 8 + 2 + 12 * 12 + 4 + 6 + 8 + 8;
    const view = new DataView(tiff.buffer);
    expect(view.getUint16(pixelOffset, true)).toBe(255 * 257); // R → 65535
    expect(view.getUint16(pixelOffset + 2, true)).toBe(0); // G → 0
    expect(view.getUint16(pixelOffset + 4, true)).toBe(128 * 257); // B → 32896
  });

  test('throws for zero-dimension image', () => {
    expect(() => encodeTiff(makeImageData(0, 1))).toThrow(RangeError);
    expect(() => encodeTiff(makeImageData(1, 0))).toThrow(RangeError);
  });

  test('IFD has 12 entries', () => {
    const tiff = encodeTiff(makeImageData(4, 4));
    const view = new DataView(tiff.buffer);
    expect(view.getUint16(8, true)).toBe(12);
  });
});
