/**
 * Round-trip tests for the M6 format decoders: encode a tiny image with the same
 * library, decode it back through `decodeWithStrategy`, and check the pixels.
 * Runs in the chromium (gl) project so real `ImageData`, `OffscreenCanvas` and
 * `Blob` are available — the same shape as the worker these run in.
 */
import { describe, expect, it } from 'vitest';
import * as UTIF from 'utif';
import { writePsd } from 'ag-psd';
import { decodeWithStrategy } from '@/io/decoders';

/** A Blob carrying the given bytes. */
function blobOf(buffer: ArrayBuffer): Blob {
  return new Blob([buffer]);
}

/** A 2×2 RGBA test image: red, green, blue, white. */
const W = 2;
const H = 2;
const PIXELS = Uint8Array.from([
  255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
]);

describe('decodeWithStrategy tiff', () => {
  it('decodes a TIFF back to the original pixels', async () => {
    const buffer = UTIF.encodeImage(PIXELS, W, H) as ArrayBuffer;
    const image = await decodeWithStrategy('tiff', blobOf(buffer));
    expect(image).not.toBeNull();
    expect(image?.width).toBe(W);
    expect(image?.height).toBe(H);
    // Top-left pixel is red.
    expect([image?.data[0], image?.data[1], image?.data[2]]).toEqual([255, 0, 0]);
  });
});

describe('decodeWithStrategy psd', () => {
  it('decodes a PSD flattened composite', async () => {
    const imageData = new ImageData(new Uint8ClampedArray(PIXELS), W, H);
    const buffer = writePsd({ width: W, height: H, imageData });
    const image = await decodeWithStrategy('psd', blobOf(buffer));
    expect(image).not.toBeNull();
    expect(image?.width).toBe(W);
    expect(image?.height).toBe(H);
  });
});
