/**
 * End-to-end test that a local adjustment only affects its masked region, via the
 * public Renderer.readImage path (real Chromium).
 */
import { afterEach, describe, expect, test } from 'vitest';
import { makeLocal, type LocalAdjustment } from '@/edits/mask';
import { createDefaultEdits } from '@/edits/ranges';
import { onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { Renderer } from '@/engine/renderer';

afterEach(releaseTestResources);

const SIZE = 32;

function renderer() {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const r = new Renderer(canvas);
  onCleanup(() => {
    r.dispose();
    canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
  });
  return r;
}

/** A solid mid-grey (sRGB 128) bitmap. */
async function greyBitmap(): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    data[i * 4] = 128;
    data[i * 4 + 1] = 128;
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  const bitmap = await createImageBitmap(new ImageData(data, SIZE, SIZE));
  onCleanup(() => bitmap.close());
  return bitmap;
}

const red = (img: ImageData, x: number, y: number) => img.data[(y * SIZE + x) * 4] ?? NaN;

describe('local adjustments', () => {
  test('a masked exposure boost lifts the centre but not the corner', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const edits = createDefaultEdits(false);

    // Radial mask centred on the frame; boost exposure inside it.
    const local: LocalAdjustment = { ...makeLocal('radial'), params: { exposure: 2 } };
    const out = r.readImage(edits, undefined, undefined, undefined, [local]);

    const centre = red(out, SIZE / 2, SIZE / 2);
    const corner = red(out, 0, 0);
    expect(centre).toBeGreaterThan(corner + 40); // masked region is much brighter
    expect(corner).toBeGreaterThan(120); // corner ≈ original 128, untouched
    expect(corner).toBeLessThan(136);
  });

  test('no locals leaves the image at its original grey', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const out = r.readImage(createDefaultEdits(false), undefined, undefined, undefined, []);
    expect(red(out, SIZE / 2, SIZE / 2)).toBeGreaterThan(120);
    expect(red(out, SIZE / 2, SIZE / 2)).toBeLessThan(136);
  });

  test('invert applies the boost outside the mask instead', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const local: LocalAdjustment = {
      ...makeLocal('radial'),
      params: { exposure: 2 },
      invert: true,
    };
    const out = r.readImage(createDefaultEdits(false), undefined, undefined, undefined, [local]);
    expect(red(out, 0, 0)).toBeGreaterThan(red(out, SIZE / 2, SIZE / 2) + 40);
  });
});
