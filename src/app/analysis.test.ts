// @vitest-environment node
// fake-indexeddb + Node's Blob/File, as in library/db.test.ts.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Renderer } from '@/engine/renderer';
import { getAnalysisMap, putAnalysisMap, resetLibraryDb } from '@/library/db';
import { useAnalysisStore } from '@/store/analysisStore';

// The app layer asks editPersistence which photo is open; tests choose it.
const photo = vi.hoisted(() => ({ id: 'p1' as string | null }));
vi.mock('@/app/editPersistence', () => ({ getCurrentPhotoId: () => photo.id }));
// The subject model: tests decide what it returns (or that it is missing).
const model = vi.hoisted(() => ({ aiMask: vi.fn() }));
vi.mock('@/ai/aiMask', () => model);
const depthModel = vi.hoisted(() => ({ aiDepth: vi.fn() }));
vi.mock('@/ai/aiDepth', () => depthModel);

import {
  analyse,
  ensureAnalysis,
  heuristicMap,
  loadAnalysisMaps,
  toAnalysisMap,
  type PixelSample,
} from '@/app/analysis';

/** An RGBA sample built from a per-pixel colour. */
function sample(
  width: number,
  height: number,
  pixel: (x: number, y: number) => readonly [number, number, number],
): PixelSample {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([...pixel(x, y), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

/** Blue sky over dark ground. */
const skyPhoto = () => sample(20, 20, (_, y) => (y < 8 ? [100, 150, 230] : [40, 30, 20]));
/** A bright red square on a grey frame. */
const subjectPhoto = () =>
  sample(20, 20, (x, y) => (x >= 6 && x < 14 && y >= 6 && y < 14 ? [220, 40, 40] : [90, 90, 90]));

function fakeRenderer(read: PixelSample | null) {
  const mocks = {
    readAnalysisSample: vi.fn(() => read),
    setAnalysisMap: vi.fn(),
    clearAnalysisMaps: vi.fn(),
  };
  return { mocks, renderer: mocks as unknown as Renderer };
}

const at = (map: { data: Uint8Array; width: number }, x: number, y: number) =>
  map.data[y * map.width + x]!;

beforeEach(() => {
  photo.id = 'p1';
  useAnalysisStore.setState({ version: 0, pending: {}, errors: {} });
});

afterEach(async () => {
  await resetLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('photo-editor');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
});

describe('toAnalysisMap', () => {
  it('rounds to bytes and clamps values outside 0..1', () => {
    const map = toAnalysisMap(new Float32Array([-1, 0, 0.5, 1, 2]), 5, 1, 'test');
    expect(Array.from(map.data)).toEqual([0, 0, 128, 255, 255]);
    expect([map.width, map.height, map.modelId]).toEqual([5, 1, 'test']);
  });
});

describe('heuristicMap', () => {
  it('selects the sky and not the ground', () => {
    const map = heuristicMap('sky', skyPhoto());
    expect(at(map, 10, 1)).toBeGreaterThan(200);
    expect(at(map, 10, 18)).toBeLessThan(30);
    expect(map.modelId).toBe('heuristic');
  });

  it('selects a distinct centre object and not the frame', () => {
    const map = heuristicMap('subject', subjectPhoto());
    expect(at(map, 10, 10)).toBeGreaterThan(200);
    expect(at(map, 1, 1)).toBeLessThan(30);
  });
});

describe('analyse subject', () => {
  it('uses the model result and records u2netp', async () => {
    model.aiMask.mockResolvedValue({ mask: new Float32Array([1, 0, 1, 0]), width: 2, height: 2 });
    const { renderer } = fakeRenderer(subjectPhoto());
    await analyse('subject', renderer);
    const saved = await getAnalysisMap('p1', 'subject');
    expect(saved?.modelId).toBe('u2netp');
    expect(Array.from(saved!.data)).toEqual([255, 0, 255, 0]);
    expect(useAnalysisStore.getState().errors.subject).toBeUndefined();
  });

  it('falls back to the heuristic, and says so, when the model is not available', async () => {
    const { ModelNotAvailableError } = await import('@/ai/models');
    model.aiMask.mockRejectedValue(new ModelNotAvailableError('missing'));
    const { renderer } = fakeRenderer(subjectPhoto());
    await analyse('subject', renderer);
    expect((await getAnalysisMap('p1', 'subject'))?.modelId).toBe('heuristic');
    expect(useAnalysisStore.getState().errors.subject).toMatch(/basic detection/i);
  });

  it('reports any other model failure instead of silently using the heuristic', async () => {
    model.aiMask.mockRejectedValue(new Error('inference exploded'));
    const { renderer } = fakeRenderer(subjectPhoto());
    await analyse('subject', renderer);
    expect(await getAnalysisMap('p1', 'subject')).toBeUndefined();
    expect(useAnalysisStore.getState().errors.subject).toMatch(/exploded/);
  });
});

describe('analyse', () => {
  it('computes, saves and hands the map to the renderer', async () => {
    const { mocks, renderer } = fakeRenderer(skyPhoto());
    await analyse('sky', renderer);
    const saved = await getAnalysisMap('p1', 'sky');
    expect(saved?.modelId).toBe('heuristic');
    expect(at(saved!, 10, 1)).toBeGreaterThan(200);
    expect(mocks.setAnalysisMap).toHaveBeenCalledWith(
      'sky',
      expect.objectContaining({ width: 20 }),
    );
    const state = useAnalysisStore.getState();
    expect(state.version).toBe(1);
    expect(state.pending.sky).toBe(false);
    expect(state.errors).toEqual({});
  });

  it('reports an error instead of throwing when no photo is open', async () => {
    photo.id = null;
    const { mocks, renderer } = fakeRenderer(skyPhoto());
    await analyse('sky', renderer);
    expect(useAnalysisStore.getState().errors.sky).toMatch(/open a photo/i);
    expect(mocks.setAnalysisMap).not.toHaveBeenCalled();
  });

  it('stores the depth model result as 8-bit depth', async () => {
    depthModel.aiDepth.mockResolvedValue({ depth: new Float32Array([0, 1]), width: 2, height: 1 });
    const { renderer } = fakeRenderer(skyPhoto());
    await analyse('depth', renderer);
    const saved = await getAnalysisMap('p1', 'depth');
    expect(saved?.modelId).toBe('depth-anything-v2-small');
    expect(Array.from(saved!.data)).toEqual([0, 255]);
  });

  it('explains that depth is unavailable when the model cannot load (no fallback)', async () => {
    const { ModelNotAvailableError } = await import('@/ai/models');
    depthModel.aiDepth.mockRejectedValue(new ModelNotAvailableError('missing'));
    const { renderer } = fakeRenderer(skyPhoto());
    await analyse('depth', renderer);
    expect(useAnalysisStore.getState().errors.depth).toMatch(/depth model could not be loaded/i);
    expect(useAnalysisStore.getState().pending.depth).toBe(false);
    expect(await getAnalysisMap('p1', 'depth')).toBeUndefined();
  });

  it('drops the result when the user has moved to another photo meanwhile', async () => {
    const { mocks, renderer } = fakeRenderer(skyPhoto());
    mocks.readAnalysisSample.mockImplementation(() => {
      photo.id = 'other';
      return skyPhoto();
    });
    await analyse('sky', renderer);
    expect(await getAnalysisMap('p1', 'sky')).toBeUndefined();
    expect(mocks.setAnalysisMap).not.toHaveBeenCalled();
  });
});

describe('loadAnalysisMaps / ensureAnalysis', () => {
  it('replaces the renderer maps with the saved ones for the open photo', async () => {
    await putAnalysisMap('p1', 'subject', toAnalysisMap(new Float32Array([1, 0]), 2, 1, 'saved'));
    useAnalysisStore.getState().setError('sky', 'stale');
    const { mocks, renderer } = fakeRenderer(null);
    await loadAnalysisMaps(renderer);
    expect(mocks.clearAnalysisMaps).toHaveBeenCalledOnce();
    expect(mocks.setAnalysisMap).toHaveBeenCalledTimes(1);
    expect(mocks.setAnalysisMap).toHaveBeenCalledWith(
      'subject',
      expect.objectContaining({ modelId: 'saved' }),
    );
    expect(useAnalysisStore.getState().errors).toEqual({});
    expect(useAnalysisStore.getState().version).toBe(1);
  });

  it('only clears when no photo is open', async () => {
    photo.id = null;
    const { mocks, renderer } = fakeRenderer(null);
    await loadAnalysisMaps(renderer);
    expect(mocks.clearAnalysisMaps).toHaveBeenCalledOnce();
    expect(mocks.setAnalysisMap).not.toHaveBeenCalled();
  });

  it('uses a saved map without recomputing it', async () => {
    await putAnalysisMap('p1', 'sky', toAnalysisMap(new Float32Array([1]), 1, 1, 'saved'));
    const { mocks, renderer } = fakeRenderer(skyPhoto());
    await ensureAnalysis('sky', renderer);
    expect(mocks.readAnalysisSample).not.toHaveBeenCalled();
    expect(mocks.setAnalysisMap).toHaveBeenCalledWith(
      'sky',
      expect.objectContaining({ modelId: 'saved' }),
    );
  });

  it('computes a missing map', async () => {
    const { mocks, renderer } = fakeRenderer(skyPhoto());
    await ensureAnalysis('sky', renderer);
    expect(mocks.readAnalysisSample).toHaveBeenCalledOnce();
    expect(await getAnalysisMap('p1', 'sky')).toBeDefined();
  });
});
