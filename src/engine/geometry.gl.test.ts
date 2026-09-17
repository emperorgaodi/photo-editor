/**
 * Geometry through the real renderer in Chromium (ADR-003): readImage must honour
 * crop, flip and rotate at full resolution — the idx17 acceptance ("export
 * respects crop"). Compared against the un-cropped readImage so encode round-trip
 * differences cancel.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { IDENTITY_GEOMETRY, type Geometry } from '@/edits/geometry';
import { onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { Renderer } from '@/engine/renderer';

afterEach(releaseTestResources);

const geo = (partial: Partial<Geometry>): Geometry => ({ ...IDENTITY_GEOMETRY, ...partial });

function makeRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const renderer = new Renderer(canvas);
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  onCleanup(() => {
    renderer.dispose();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  return renderer;
}

/** A bitmap where each pixel encodes its position, so remaps are detectable. */
async function gradientBitmap(width: number, height: number): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / (width - 1)) * 255);
      data[i + 1] = Math.round((y / (height - 1)) * 255);
      data[i + 2] = 64;
      data[i + 3] = 255;
    }
  }
  const bitmap = await createImageBitmap(new ImageData(data, width, height));
  onCleanup(() => bitmap.close());
  return bitmap;
}

function pixel(image: ImageData, x: number, y: number): number[] {
  const i = (y * image.width + x) * 4;
  return Array.from(image.data.subarray(i, i + 3));
}

function expectClose(a: number[], b: number[]): void {
  a.forEach((v, i) => expect(Math.abs(v - (b[i] as number))).toBeLessThanOrEqual(2));
}

describe('renderer geometry (export)', () => {
  test('crop reduces the output size and keeps the cropped region (acceptance)', async () => {
    const renderer = makeRenderer();
    renderer.setImage('p', await gradientBitmap(8, 8));
    const full = renderer.readImage();

    const cropped = renderer.readImage(
      undefined,
      geo({ crop: { x: 0.5, y: 0, width: 0.5, height: 1 } }),
    );

    expect(cropped.width).toBe(4);
    expect(cropped.height).toBe(8);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) expectClose(pixel(cropped, x, y), pixel(full, x + 4, y));
  });

  test('flipH mirrors the image left to right', async () => {
    const renderer = makeRenderer();
    renderer.setImage('p', await gradientBitmap(8, 8));
    const full = renderer.readImage();

    const flipped = renderer.readImage(undefined, geo({ flipH: true }));

    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) expectClose(pixel(flipped, x, y), pixel(full, 7 - x, y));
  });

  test('a clockwise rotation swaps the dimensions', async () => {
    const renderer = makeRenderer();
    renderer.setImage('p', await gradientBitmap(8, 4)); // wide

    const rotated = renderer.readImage(undefined, geo({ rotate90: 1 }));

    expect(rotated.width).toBe(4);
    expect(rotated.height).toBe(8);
  });
});
