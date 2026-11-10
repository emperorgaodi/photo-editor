/**
 * Feather + Edge refinement of a local's mask (real Chromium, ADR-003). It runs on
 * the final combined coverage, so it must work for every mask kind and for masks
 * with add/subtract components. Measured on a row of the rendered image: how many
 * pixels sit in the soft transition (feather) and how many are clearly selected
 * (edge grows / shrinks the selection).
 */
import { afterEach, describe, expect, test } from 'vitest';
import type { AnalysisMap } from '@/edits/analysis';
import {
  defaultRadialMask,
  makeLocal,
  makeMaskComponent,
  type BrushMask,
  type LocalAdjustment,
  type MaskRefine,
} from '@/edits/mask';
import { createDefaultEdits } from '@/edits/ranges';
import { onCleanup, releaseTestResources } from '@/engine/glTestUtils';
import { Renderer } from '@/engine/renderer';

afterEach(releaseTestResources);

const SIZE = 256;
const MID = SIZE / 2;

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

async function greyBitmap(): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4).fill(128);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  const bitmap = await createImageBitmap(new ImageData(data, SIZE, SIZE));
  onCleanup(() => bitmap.close());
  return bitmap;
}

/** Hard left half selected (a perfectly sharp vertical edge down the middle). */
function halfMap(): AnalysisMap {
  const data = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < MID; x++) data[y * SIZE + x] = 255;
  return { width: SIZE, height: SIZE, data, modelId: 'test' };
}

/** A local that brightens whatever its mask covers by +3 stops (grey 128 → near white). */
const boost = (
  mask: LocalAdjustment['mask'],
  refine?: MaskRefine,
  extra: Partial<LocalAdjustment> = {},
): LocalAdjustment => ({
  ...makeLocal('subject'),
  mask,
  params: { exposure: 3 },
  ...(refine ? { refine } : {}),
  ...extra,
});

function renderRow(r: Renderer, local: LocalAdjustment, y = MID): number[] {
  const out = r.readImage(createDefaultEdits(false), undefined, undefined, undefined, [local]);
  return Array.from({ length: SIZE }, (_, x) => out.data[(y * SIZE + x) * 4] ?? NaN);
}

/** Pixels in the soft transition (neither untouched grey nor fully boosted). */
const transition = (row: number[]) => row.filter((v) => v > 136 && v < 248).length;
/** Pixels that are clearly selected. */
const selected = (row: number[]) => row.filter((v) => v >= 190).length;

async function withHalfMap() {
  const r = renderer();
  r.setImage('grey', await greyBitmap());
  r.setAnalysisMap('subject', halfMap());
  return r;
}

describe('mask refinement: no-op', () => {
  test('no refine and a neutral refine render byte-identically', async () => {
    const r = await withHalfMap();
    const plain = renderRow(r, boost({ kind: 'subject' }));
    const neutral = renderRow(r, boost({ kind: 'subject' }, { feather: 0, edge: 0 }));
    expect(neutral).toEqual(plain);
    expect(transition(plain)).toBeLessThanOrEqual(2); // the unrefined edge really is sharp
  });
});

describe('mask refinement: feather', () => {
  test('softens a hard edge, more with a larger value', async () => {
    const r = await withHalfMap();
    const widths = [0, 0.25, 0.5, 1].map((feather) =>
      transition(renderRow(r, boost({ kind: 'subject' }, { feather, edge: 0 }))),
    );
    expect(widths[1]!).toBeGreaterThan(widths[0]! + 1);
    expect(widths[2]!).toBeGreaterThan(widths[1]!);
    expect(widths[3]!).toBeGreaterThan(widths[2]!);
  });

  test('does not shift the edge itself (the 50% point stays put)', async () => {
    const r = await withHalfMap();
    const row = renderRow(r, boost({ kind: 'subject' }, { feather: 0.5, edge: 0 }));
    // Well inside each half the result is unchanged; the midpoint sits at the original edge.
    expect(row[MID - 40]!).toBeGreaterThan(240);
    expect(row[MID + 40]!).toBeLessThan(136);
    const mid = row[MID - 1]!;
    expect(mid).toBeGreaterThan(row[MID + 1]!); // still decreasing across the edge
  });
});

describe('mask refinement: edge', () => {
  test('a positive edge grows the selection, a negative one shrinks it', async () => {
    const r = await withHalfMap();
    const counts = [-1, -0.5, 0, 0.5, 1].map((edge) =>
      selected(renderRow(r, boost({ kind: 'subject' }, { feather: 0.5, edge }))),
    );
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]!, `edge step ${i}`).toBeGreaterThanOrEqual(counts[i - 1]!);
    }
    expect(counts[4]!).toBeGreaterThanOrEqual(counts[2]! + 3);
    expect(counts[0]!).toBeLessThanOrEqual(counts[2]! - 3);
  });

  test('edge alone moves a hard edge too', async () => {
    const r = await withHalfMap();
    const base = selected(renderRow(r, boost({ kind: 'subject' })));
    const grown = selected(renderRow(r, boost({ kind: 'subject' }, { feather: 0, edge: 1 })));
    const shrunk = selected(renderRow(r, boost({ kind: 'subject' }, { feather: 0, edge: -1 })));
    expect(grown).toBeGreaterThanOrEqual(base + 1);
    expect(shrunk).toBeLessThanOrEqual(base - 1);
  });
});

describe('mask refinement: every mask kind', () => {
  test('a radial mask', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const mask = { ...defaultRadialMask(), feather: 0 };
    const plain = transition(renderRow(r, boost(mask)));
    const soft = transition(renderRow(r, boost(mask, { feather: 1, edge: 0 })));
    expect(soft).toBeGreaterThan(plain + 6);
  });

  test('a brush mask', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const mask: BrushMask = {
      kind: 'brush',
      dabs: [{ x: 0.5, y: 0.5, radius: 0.25, erase: false }],
      feather: 0,
    };
    const plain = transition(renderRow(r, boost(mask)));
    const soft = transition(renderRow(r, boost(mask, { feather: 1, edge: 0 })));
    expect(soft).toBeGreaterThan(plain + 6);
  });

  test('refines the combined result of a mask with a subtract component', async () => {
    const r = renderer();
    r.setImage('grey', await greyBitmap());
    const outer = { ...defaultRadialMask(), radiusX: 0.4, radiusY: 0.4, feather: 0 };
    const hole = {
      ...makeMaskComponent('radial', 'subtract'),
      mask: { ...defaultRadialMask(), radiusX: 0.15, radiusY: 0.15, feather: 0 },
    };
    const inCentre = (row: number[]) => transition(row.slice(80, 176)); // only the hole's edges
    const plain = inCentre(renderRow(r, boost(outer, undefined, { components: [hole] })));
    const soft = inCentre(
      renderRow(r, boost(outer, { feather: 1, edge: 0 }, { components: [hole] })),
    );
    expect(soft).toBeGreaterThan(plain + 6);
  });
});
