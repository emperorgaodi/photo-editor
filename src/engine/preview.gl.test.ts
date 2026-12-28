/**
 * The on-screen preview: it works at screen resolution, reuses the last result when
 * only the view moves, and applies the same edits as an export.
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import { makeRedEyeSpot } from '@/edits/redEye';
import { createDefaultEdits } from '@/edits/ranges';
import { flipRows, onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { Renderer, type Rgb } from '@/engine/renderer';
import { readRgba8 } from '@/engine/renderTarget';
import type { View } from '@/engine/view';

const BACKGROUND: Rgb = [0, 0, 0];
const VIEWPORT = 32;
const PHOTO = 256;
const FIT: View = { zoom: VIEWPORT / PHOTO, center: { x: 0.5, y: 0.5 }, mode: 'fit' };

afterEach(releaseTestResources);

async function setup(color = 'rgb(200, 40, 40)') {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = VIEWPORT;
  const renderer = new Renderer(canvas);
  const gl = canvas.getContext('webgl2')!;
  const photo = document.createElement('canvas');
  photo.width = photo.height = PHOTO;
  const context = photo.getContext('2d')!;
  context.fillStyle = color;
  context.fillRect(0, 0, PHOTO, PHOTO);
  const bitmap = await createImageBitmap(photo);
  renderer.setImage('photo', bitmap);
  onCleanup(() => {
    renderer.dispose();
    bitmap.close();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  const pixel = (x: number, y: number) => {
    const rows = flipRows(readRgba8(gl, null), VIEWPORT, VIEWPORT);
    return Array.from(rows.subarray((y * VIEWPORT + x) * 4, (y * VIEWPORT + x) * 4 + 3));
  };
  return { renderer, gl, pixel };
}

describe('preview', () => {
  test('dragging a slider keeps the photo the same size on screen', async () => {
    const { renderer, pixel } = await setup();
    // At 100% the photo overfills the canvas, so any background means it shrank.
    const view: View = { ...FIT, zoom: (VIEWPORT / PHOTO) * 1.5, mode: 'manual' };
    const edits = { ...createDefaultEdits(false), exposure: 0.5 };

    renderer.render(view, BACKGROUND, { edits, quality: 'proxy' });

    expect(pixel(1, 1)[0]).toBeGreaterThan(150);
  });

  test('works at screen resolution, not photo resolution', async () => {
    const { renderer, gl } = await setup();
    const viewport = vi.spyOn(gl, 'viewport');
    const edits = { ...createDefaultEdits(false), exposure: 0.5, contrast: 20, vibrance: 10 };

    renderer.render(FIT, BACKGROUND, { edits });

    expect(Math.max(...viewport.mock.calls.map(([, , width]) => width))).toBe(VIEWPORT);
  });

  test('panning re-runs only the final pass; an edit re-runs the chain', async () => {
    const { renderer, gl } = await setup();
    const edits = { ...createDefaultEdits(false), exposure: 0.5, vibrance: 10 };
    renderer.render(FIT, BACKGROUND, { edits });
    const draw = vi.spyOn(gl, 'drawArrays');

    renderer.render({ ...FIT, center: { x: 0.4, y: 0.5 } }, BACKGROUND, { edits });
    expect(draw).toHaveBeenCalledTimes(1);

    renderer.render(FIT, BACKGROUND, { edits: { ...edits, exposure: 1 } });
    expect(draw.mock.calls.length).toBeGreaterThan(2);
  });

  test('drawing plus a histogram allocates no textures once warmed up', async () => {
    const { renderer, gl } = await setup();
    const frame = (exposure: number) => {
      const edits = { ...createDefaultEdits(false), exposure, highlights: -20, clarity: 10 };
      renderer.render(FIT, BACKGROUND, { edits });
      renderer.readHistogramSample(edits);
    };
    frame(0.1);
    const allocate = vi.spyOn(gl, 'texImage2D');

    frame(0.2);

    // Only the histogram's own small readback target.
    expect(allocate).toHaveBeenCalledTimes(1);
  });

  test('a histogram or export between draws does not disturb a cached preview', async () => {
    const { renderer, pixel } = await setup();
    const edits = { ...createDefaultEdits(false), exposure: 0.5, vibrance: 10 };
    renderer.render(FIT, BACKGROUND, { edits });
    const before = pixel(16, 16);

    renderer.readHistogramSample({ ...edits, exposure: -4 });
    renderer.readImage({ ...edits, exposure: -4 });
    renderer.render(FIT, BACKGROUND, { edits });

    expect(pixel(16, 16)).toEqual(before);
  });

  test('red-eye correction shows on screen and in the export', async () => {
    const { renderer, pixel } = await setup();
    const edits = createDefaultEdits(false);
    const redEye = [{ ...makeRedEyeSpot(0.5, 0.5, 0.2), darken: 1 }];

    renderer.render(FIT, BACKGROUND, { edits, redEye });
    const exported = renderer.readImage(edits, undefined, undefined, null, [], [], redEye);
    const centre = ((PHOTO / 2) * PHOTO + PHOTO / 2) * 4;

    expect(pixel(16, 16)[0]).toBeLessThan(100);
    expect(pixel(1, 1)[0]).toBeGreaterThan(180);
    expect(exported.data[centre]).toBeLessThan(100);
  });
});
