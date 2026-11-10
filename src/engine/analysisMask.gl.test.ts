/**
 * Image-driven masks (subject / sky / depth) read a per-photo analysis map. The map
 * is computed on the uncropped source, so it must follow crop/rotate/flip exactly
 * like the photo does. Real Chromium (ADR-003), through the public Renderer path.
 */
import { afterEach, describe, expect, test } from 'vitest';
import type { AnalysisMap } from '@/edits/analysis';
import { IDENTITY_GEOMETRY, type Geometry } from '@/edits/geometry';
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
  const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(128);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const bitmap = await createImageBitmap(new ImageData(data, SIZE, SIZE));
  onCleanup(() => bitmap.close());
  return bitmap;
}

function mapOf(fn: (x: number, y: number) => number): AnalysisMap {
  const data = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) data[y * SIZE + x] = fn(x, y);
  return { width: SIZE, height: SIZE, data, modelId: 'test' };
}

/** Left half selected, right half not. */
const leftHalf = () => mapOf((x) => (x < SIZE / 2 ? 255 : 0));

const px = (img: ImageData, x: number, y: number) => img.data[(y * img.width + x) * 4] ?? NaN;

/** A local that brightens whatever its mask covers by +3 stops (grey 128 → near white). */
const boost = (mask: LocalAdjustment['mask']): LocalAdjustment => ({
  ...makeLocal('subject'),
  mask,
  params: { exposure: 3 },
});

const render = (
  r: Renderer,
  local: LocalAdjustment,
  geometry: Geometry | undefined = undefined,
): ImageData => r.readImage(createDefaultEdits(false), geometry, undefined, undefined, [local]);

const BOOSTED = 240; // covered pixels end up near white
const ORIGINAL_MAX = 136; // uncovered pixels stay near the original 128

describe('analysis-map masks', () => {
  test('a subject map selects the half of the photo it covers', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    const out = render(r, boost({ kind: 'subject' }));
    expect(px(out, 4, 16)).toBeGreaterThan(BOOSTED);
    expect(px(out, 28, 16)).toBeLessThan(ORIGINAL_MAX);
  });

  test('a sky map works the same way, independently of the subject map', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap(
      'sky',
      mapOf((_, y) => (y < SIZE / 2 ? 255 : 0)),
    );
    const out = render(r, boost({ kind: 'sky' }));
    expect(px(out, 16, 4)).toBeGreaterThan(BOOSTED);
    expect(px(out, 16, 28)).toBeLessThan(ORIGINAL_MAX);
  });

  test('the selection follows a horizontal flip', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    const out = render(r, boost({ kind: 'subject' }), { ...IDENTITY_GEOMETRY, flipH: true });
    expect(px(out, 28, 16)).toBeGreaterThan(BOOSTED); // the covered left half is now on the right
    expect(px(out, 4, 16)).toBeLessThan(ORIGINAL_MAX);
  });

  test('cropping to the uncovered half selects nothing; to the covered half selects everything', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    const local = boost({ kind: 'subject' });

    const uncovered = render(r, local, {
      ...IDENTITY_GEOMETRY,
      crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
    });
    for (const [x, y] of [
      [2, 4],
      [8, 16],
      [13, 28],
    ] as const) {
      expect(px(uncovered, x, y), `uncovered (${x},${y})`).toBeLessThan(ORIGINAL_MAX);
    }

    const covered = render(r, local, {
      ...IDENTITY_GEOMETRY,
      crop: { x: 0, y: 0, width: 0.5, height: 1 },
    });
    for (const [x, y] of [
      [2, 4],
      [8, 16],
      [13, 28],
    ] as const) {
      expect(px(covered, x, y), `covered (${x},${y})`).toBeGreaterThan(BOOSTED);
    }
  });

  test('a 90° rotation turns a left/right split into a top/bottom split', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    const out = render(r, boost({ kind: 'subject' }), { ...IDENTITY_GEOMETRY, rotate90: 1 });
    expect(Math.abs(px(out, 16, 4) - px(out, 16, 28))).toBeGreaterThan(100);
    expect(Math.abs(px(out, 4, 16) - px(out, 28, 16))).toBeLessThan(15);
  });

  test('a depth mask selects only the band of the depth map inside its range', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    // Depth ramps from 0 (left, nearest) to 255 (right, farthest).
    r.setAnalysisMap(
      'depth',
      mapOf((x) => Math.round((x / (SIZE - 1)) * 255)),
    );
    const out = render(r, boost({ kind: 'depth', range: [0.4, 0.6], feather: 0 }));
    expect(px(out, 15, 16)).toBeGreaterThan(BOOSTED); // depth ≈ 0.48
    expect(px(out, 3, 16)).toBeLessThan(ORIGINAL_MAX); // near
    expect(px(out, 28, 16)).toBeLessThan(ORIGINAL_MAX); // far
  });

  test('a depth feather softens the band edge', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap(
      'depth',
      mapOf((x) => Math.round((x / (SIZE - 1)) * 255)),
    );
    const hard = render(r, boost({ kind: 'depth', range: [0.4, 0.6], feather: 0 }));
    const soft = render(r, boost({ kind: 'depth', range: [0.4, 0.6], feather: 0.3 }));
    // Just outside the band: hard = untouched, soft = partly lifted.
    expect(px(soft, 10, 16)).toBeGreaterThan(px(hard, 10, 16) + 8);
  });

  test('with no map loaded the mask covers nothing', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const masks: LocalAdjustment['mask'][] = [
      { kind: 'subject' },
      { kind: 'sky' },
      { kind: 'depth', range: [0, 1], feather: 0 },
    ];
    for (const mask of masks) {
      const out = render(r, boost(mask));
      expect(px(out, 4, 16)).toBeLessThan(ORIGINAL_MAX);
      expect(px(out, 28, 16)).toBeLessThan(ORIGINAL_MAX);
    }
  });

  test('clearing a map removes its selection', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    expect(px(render(r, boost({ kind: 'subject' })), 4, 16)).toBeGreaterThan(BOOSTED);
    r.setAnalysisMap('subject', null);
    expect(px(render(r, boost({ kind: 'subject' })), 4, 16)).toBeLessThan(ORIGINAL_MAX);
  });

  test('maps survive the same photo being re-uploaded (e.g. after a fill patch)', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    r.setImage('grey#patch1', await greyBitmap());
    expect(px(render(r, boost({ kind: 'subject' })), 4, 16)).toBeGreaterThan(BOOSTED);
  });

  test('clearAnalysisMaps drops every map', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    r.setAnalysisMap('subject', leftHalf());
    r.setAnalysisMap('sky', leftHalf());
    r.clearAnalysisMaps();
    expect(px(render(r, boost({ kind: 'subject' })), 4, 16)).toBeLessThan(ORIGINAL_MAX);
    expect(px(render(r, boost({ kind: 'sky' })), 4, 16)).toBeLessThan(ORIGINAL_MAX);
  });

  test('a map whose data does not match its size is rejected', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    expect(() =>
      r.setAnalysisMap('subject', {
        width: 4,
        height: 4,
        data: new Uint8Array(10),
        modelId: 'bad',
      }),
    ).toThrow(/4.*4/);
  });
});

describe('readAnalysisSample', () => {
  test('is null before a photo is loaded', () => {
    expect(renderer().readAnalysisSample(16)).toBeNull();
  });

  test('returns an untouched copy scaled to the requested long edge', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const sample = r.readAnalysisSample(16)!;
    expect([sample.width, sample.height]).toEqual([16, 16]);
    expect(px(sample, 8, 8)).toBeGreaterThan(124); // still the original grey 128
    expect(px(sample, 8, 8)).toBeLessThan(132);
  });

  test('keeps the aspect ratio and never upscales', async () => {
    const r = renderer();
    const data = new Uint8ClampedArray(40 * 20 * 4).fill(200);
    const wide = await createImageBitmap(new ImageData(data, 40, 20));
    onCleanup(() => wide.close());
    r.setImage('wide', wide);
    const small = r.readAnalysisSample(20)!;
    expect([small.width, small.height]).toEqual([20, 10]);
    const same = r.readAnalysisSample(500)!;
    expect([same.width, same.height]).toEqual([40, 20]);
  });

  test('ignores the edits and crop applied to the photo on screen', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    // Edits are passed to readImage per call, never stored: the sample is always the raw photo.
    r.readImage(
      { ...createDefaultEdits(false), exposure: 3 },
      { ...IDENTITY_GEOMETRY, crop: { x: 0, y: 0, width: 0.5, height: 0.5 } },
    );
    const sample = r.readAnalysisSample(32)!;
    expect([sample.width, sample.height]).toEqual([32, 32]);
    expect(px(sample, 16, 16)).toBeLessThan(132);
  });
});
