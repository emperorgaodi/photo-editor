/** Decodes a DNG built here through the real LibRaw, in real Chromium. */
import { expect, test } from 'vitest';
import { decodeImage } from '@/io/decodeImage';
import { DNG_SIZE, makeDng } from '@/io/testDng';

test('a RAW photo opens with the right brightness and colour', async () => {
  const file = new File([makeDng([0.5, 0.2, 0.1])], 'photo.dng');

  const result = await decodeImage(file, {
    createImageBitmap: (image, options) => createImageBitmap(image, options),
  });

  if (!result.ok) throw new Error(result.message);
  const { bitmap, format } = result.image;
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(bitmap, 0, 0);
  const [r, g, b] = context.getImageData(DNG_SIZE / 2, DNG_SIZE / 2, 1, 1).data;
  expect(format).toBe('raw');
  // sRGB encodings of 0.5, 0.2 and 0.1.
  expect(Math.abs(r! - 188)).toBeLessThanOrEqual(3);
  expect(Math.abs(g! - 124)).toBeLessThanOrEqual(3);
  expect(Math.abs(b! - 89)).toBeLessThanOrEqual(3);
});
