/**
 * End-to-end GPU tests for the canvas renderer: loading, view transform,
 * background, re-upload avoidance and context-loss recovery. Real Chromium (ADR-003).
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  expectBytesClose,
  flipRows,
  onCleanup,
  releaseTestResources,
  testPattern,
} from '@/engine/glTestUtils';
import { createDefaultEdits } from '@/edits/ranges';
import { Renderer, type RendererCallbacks, type Rgb } from '@/engine/renderer';
import { readRgba8 } from '@/engine/renderTarget';
import type { View } from '@/engine/view';

/** Magenta never appears in the test pattern, so it identifies background pixels. */
const BACKGROUND: Rgb = [1, 0, 1];
const BACKGROUND_BYTES = [255, 0, 255, 255];
const IMAGE_SIZE = 4;

afterEach(releaseTestResources);

function createCanvasRenderer(width: number, height: number, callbacks: RendererCallbacks = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const renderer = new Renderer(canvas, callbacks);
  const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  onCleanup(() => {
    renderer.dispose();
    // Browsers cap live contexts; release this one rather than waiting for GC.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  /** Reads the canvas top row first, matching image order. */
  const readCanvas = () => flipRows(readRgba8(gl, null), width, height);
  return { canvas, renderer, gl, readCanvas };
}

async function patternBitmap(): Promise<ImageBitmap> {
  const pixels = new ImageData(
    new Uint8ClampedArray(testPattern(IMAGE_SIZE)),
    IMAGE_SIZE,
    IMAGE_SIZE,
  );
  const bitmap = await createImageBitmap(pixels);
  onCleanup(() => bitmap.close());
  return bitmap;
}

function view(zoom: number, x = 0.5, y = 0.5): View {
  return { zoom, center: { x, y }, mode: 'manual' };
}

/** Pixel (x, y) of a top-row-first RGBA buffer. */
function pixelAt(pixels: Uint8Array, width: number, x: number, y: number): number[] {
  const offset = (y * width + x) * 4;
  return Array.from(pixels.subarray(offset, offset + 4));
}

function everyPixel(pixels: Uint8Array, width: number, height: number): number[][] {
  const all: number[][] = [];
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) all.push(pixelAt(pixels, width, x, y));
  return all;
}

describe('Renderer', () => {
  test('draws the photo upright and unchanged when it exactly fills the canvas at 100%', async () => {
    const { renderer, readCanvas } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE);
    renderer.setImage('photo', await patternBitmap());

    renderer.render(view(1), BACKGROUND);

    expectBytesClose(readCanvas(), testPattern(IMAGE_SIZE));
  });

  test('at 100% one image pixel covers exactly one device pixel, surrounded by background', async () => {
    const size = 8;
    const { renderer, readCanvas } = createCanvasRenderer(size, size);
    renderer.setImage('photo', await patternBitmap());

    renderer.render(view(1), BACKGROUND);

    const pixels = readCanvas();
    const pattern = testPattern(IMAGE_SIZE);
    for (let y = 0; y < IMAGE_SIZE; y++) {
      for (let x = 0; x < IMAGE_SIZE; x++) {
        expectBytesClose(pixelAt(pixels, size, x + 2, y + 2), pixelAt(pattern, IMAGE_SIZE, x, y));
      }
    }
    expect(pixelAt(pixels, size, 0, 0)).toEqual(BACKGROUND_BYTES);
    expect(pixelAt(pixels, size, 7, 7)).toEqual(BACKGROUND_BYTES);
  });

  test('zooming in to 200% fills the canvas with no background showing', async () => {
    const size = 8;
    const { renderer, readCanvas } = createCanvasRenderer(size, size);
    renderer.setImage('photo', await patternBitmap());

    renderer.render(view(2), BACKGROUND);

    expect(everyPixel(readCanvas(), size, size)).not.toContainEqual(BACKGROUND_BYTES);
  });

  test('panning changes which image pixels are shown', async () => {
    const size = 8;
    const { renderer, readCanvas } = createCanvasRenderer(size, size);
    renderer.setImage('photo', await patternBitmap());
    const pattern = testPattern(IMAGE_SIZE);

    // Centre the view on the image's left edge: its first column lands at canvas column 4.
    renderer.render(view(1, 0, 0.5), BACKGROUND);

    const pixels = readCanvas();
    expectBytesClose(pixelAt(pixels, size, 4, 2), pixelAt(pattern, IMAGE_SIZE, 0, 0));
    expect(pixelAt(pixels, size, 3, 2)).toEqual(BACKGROUND_BYTES);
  });

  test('zooming and panning never convert or upload the photo again', async () => {
    const { renderer } = createCanvasRenderer(8, 8);
    const bitmap = await patternBitmap();
    renderer.setImage('photo', bitmap);

    for (const zoom of [0.5, 1, 2, 4, 8]) renderer.render(view(zoom, zoom / 10, 0.5), BACKGROUND);
    renderer.setImage('photo', bitmap);

    expect(renderer.conversionCount).toBe(1);
  });

  test('loading a different photo converts it', async () => {
    const { renderer } = createCanvasRenderer(4, 4);
    const bitmap = await patternBitmap();

    renderer.setImage('first', bitmap);
    renderer.setImage('second', bitmap);

    expect(renderer.conversionCount).toBe(2);
    expect(renderer.imageSize).toEqual({ width: IMAGE_SIZE, height: IMAGE_SIZE });
  });

  test('draws only the background when no photo is loaded', () => {
    const size = 4;
    const { renderer, readCanvas } = createCanvasRenderer(size, size);

    renderer.render(view(1), BACKGROUND);

    for (const pixel of everyPixel(readCanvas(), size, size))
      expect(pixel).toEqual(BACKGROUND_BYTES);
  });

  test('clearImage unloads the photo', async () => {
    const { renderer } = createCanvasRenderer(4, 4);
    renderer.setImage('photo', await patternBitmap());

    renderer.clearImage();

    expect(renderer.imageSize).toBeNull();
  });

  /*
   * Context loss is exercised with dispatched events rather than
   * WEBGL_lose_context: headless Chromium never fires webglcontextrestored, and
   * desktop Chromium throttles restores after a few losses, so a real
   * lose/restore cycle cannot be tested reliably. These cover the renderer's part.
   */
  test('on context loss it lets the browser restore, pauses drawing and refuses uploads', async () => {
    const onContextLost = vi.fn();
    const { canvas, renderer } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE, { onContextLost });
    const bitmap = await patternBitmap();
    renderer.setImage('photo', bitmap);

    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);

    expect(lost.defaultPrevented).toBe(true);
    expect(onContextLost).toHaveBeenCalledOnce();
    expect(renderer.capabilities).toBeNull();
    expect(renderer.imageSize).toBeNull();
    expect(() => renderer.setImage('photo', bitmap)).toThrow(/context is lost/);
    expect(() => renderer.render(view(1), BACKGROUND)).not.toThrow();
  });

  test('on restore it rebuilds GPU resources so the photo can be shown again', async () => {
    const onContextRestored = vi.fn();
    const { canvas, renderer, readCanvas } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE, {
      onContextRestored,
    });
    const bitmap = await patternBitmap();
    renderer.setImage('photo', bitmap);
    canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));

    canvas.dispatchEvent(new Event('webglcontextrestored'));
    renderer.setImage('photo', bitmap);
    renderer.render(view(1), BACKGROUND);

    expect(onContextRestored).toHaveBeenCalledOnce();
    expect(renderer.capabilities).not.toBeNull();
    expectBytesClose(readCanvas(), testPattern(IMAGE_SIZE));
  });
});

/** A bitmap filled with a single RGBA colour. */
async function solidBitmap(
  rgba: readonly [number, number, number, number],
  size = IMAGE_SIZE,
): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i);
  const bitmap = await createImageBitmap(new ImageData(data, size, size));
  onCleanup(() => bitmap.close());
  return bitmap;
}

describe('before/after split', () => {
  test('shows the original on the left of the divider and the edit on the right', async () => {
    const size = 8;
    const { renderer, readCanvas } = createCanvasRenderer(size, size);
    renderer.setImage('grey', await solidBitmap([128, 128, 128, 255], size));
    const edits = { ...createDefaultEdits(false), exposure: 2 };

    renderer.render(view(1), BACKGROUND, { edits, split: 0.5 });

    const pixels = readCanvas();
    const left = pixelAt(pixels, size, 1, 4)[0] ?? 0; // original grey
    const right = pixelAt(pixels, size, 6, 4)[0] ?? 0; // +2 EV, brighter
    expect(right).toBeGreaterThan(left + 20);
  });
});

describe('readHistogramSample', () => {
  test('returns null when no photo is loaded', () => {
    const { renderer } = createCanvasRenderer(4, 4);
    expect(renderer.readHistogramSample()).toBeNull();
  });

  test('reads the encoded photo back so a white image bins to 255', async () => {
    const { renderer } = createCanvasRenderer(4, 4);
    renderer.setImage('white', await solidBitmap([255, 255, 255, 255]));

    const sample = renderer.readHistogramSample();

    expect(sample).not.toBeNull();
    if (!sample) return;
    for (let i = 0; i < sample.data.length; i += 4) {
      expect(Array.from(sample.data.subarray(i, i + 3))).toEqual([255, 255, 255]);
    }
  });
});

describe('clipping overlay', () => {
  test('paints blown highlights red', async () => {
    const { renderer, readCanvas } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE);
    renderer.setImage('white', await solidBitmap([255, 255, 255, 255]));

    renderer.render(view(1), BACKGROUND, { showClipping: true });

    for (const pixel of everyPixel(readCanvas(), IMAGE_SIZE, IMAGE_SIZE))
      expect(pixel).toEqual([255, 0, 0, 255]);
  });

  test('paints crushed shadows blue', async () => {
    const { renderer, readCanvas } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE);
    renderer.setImage('black', await solidBitmap([0, 0, 0, 255]));

    renderer.render(view(1), BACKGROUND, { showClipping: true });

    for (const pixel of everyPixel(readCanvas(), IMAGE_SIZE, IMAGE_SIZE))
      expect(pixel).toEqual([0, 0, 255, 255]);
  });

  test('leaves pixels untouched when clipping is off (uniform does not leak)', async () => {
    const { renderer, readCanvas } = createCanvasRenderer(IMAGE_SIZE, IMAGE_SIZE);
    renderer.setImage('white', await solidBitmap([255, 255, 255, 255]));

    renderer.render(view(1), BACKGROUND, { showClipping: true });
    renderer.render(view(1), BACKGROUND, { showClipping: false });

    for (const pixel of everyPixel(readCanvas(), IMAGE_SIZE, IMAGE_SIZE))
      expect(pixel).toEqual([255, 255, 255, 255]);
  });
});
