/**
 * Computes, stores and loads the per-photo analysis maps behind the Subject, Sky
 * and Depth masks.
 *
 * `analyse` reads a small copy of the untouched photo, builds the map (subject: the bundled
 * U²-Netp model, falling back to the colour/flood-fill heuristics in `edits/autoMask`
 * if it cannot load; sky: the heuristics; depth: the bundled Depth Anything model, no fallback), saves it to the library database so it
 * survives a reload, and hands it to the renderer. `loadAnalysisMaps` does the
 * reverse when a photo is opened. Results for a photo the user has already left
 * are dropped.
 */
import { getCurrentPhotoId } from '@/app/editPersistence';
import { ANALYSIS_KINDS, type AnalysisKind, type AnalysisMap } from '@/edits/analysis';
import { skyCoverage, subjectCoverage } from '@/edits/autoMask';
import { ModelNotAvailableError } from '@/ai/models';
import type { Renderer } from '@/engine/renderer';
import { getAnalysisMap, putAnalysisMap } from '@/library/db';
import { useAnalysisStore } from '@/store/analysisStore';
import { useJobStore } from '@/store/jobStore';

/** Longest edge of the photo copy that gets analysed. */
export const ANALYSIS_MAX_EDGE = 512;

const JOB_LABEL: Record<AnalysisKind, string> = {
  subject: 'Analysing subject',
  sky: 'Analysing sky',
  depth: 'Analysing depth',
};

/** The pixels a heuristic reads: RGBA bytes, row 0 first (an `ImageData` fits). */
export interface PixelSample {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

/** Packs 0..1 coverage into an 8-bit map (values outside 0..1 are clamped). */
export function toAnalysisMap(
  coverage: Float32Array,
  width: number,
  height: number,
  modelId: string,
): AnalysisMap {
  const data = new Uint8Array(coverage.length);
  for (let i = 0; i < coverage.length; i++) {
    data[i] = Math.round(Math.min(1, Math.max(0, coverage[i]!)) * 255);
  }
  return { width, height, data, modelId };
}

/** Subject or sky coverage from the colour/flood-fill heuristics. */
export function heuristicMap(kind: 'subject' | 'sky', sample: PixelSample): AnalysisMap {
  const coverage = kind === 'sky' ? skyCoverage(sample) : subjectCoverage(sample);
  return toAnalysisMap(coverage, sample.width, sample.height, 'heuristic');
}

/** Shown when the AI model could not be used and the colour heuristic stepped in. */
const BASIC_DETECTION_NOTE = 'Using basic detection (the AI model is not available).';

const DEPTH_UNAVAILABLE = 'The depth model could not be loaded, so the depth mask is unavailable.';

async function compute(
  kind: AnalysisKind,
  renderer: Renderer,
): Promise<{ map: AnalysisMap; note?: string }> {
  const sample = renderer.readAnalysisSample(ANALYSIS_MAX_EDGE);
  if (!sample) throw new Error('Open a photo first.');
  if (kind === 'depth') {
    // No heuristic stands in for depth: without the model there is nothing to fall back to.
    try {
      const { aiDepth } = await import('@/ai/aiDepth');
      const { depth, width, height } = await aiDepth(sample.data, sample.width, sample.height);
      return { map: toAnalysisMap(depth, width, height, 'depth-anything-v2-small') };
    } catch (error) {
      if (error instanceof ModelNotAvailableError) throw new Error(DEPTH_UNAVAILABLE);
      throw error;
    }
  }
  if (kind === 'subject') {
    try {
      // Loaded on demand: the ONNX runtime is only fetched when a subject mask is used.
      const { aiMask } = await import('@/ai/aiMask');
      const { mask, width, height } = await aiMask(sample.data, sample.width, sample.height);
      return { map: toAnalysisMap(mask, width, height, 'u2netp') };
    } catch (error) {
      if (!(error instanceof ModelNotAvailableError)) throw error;
      return { map: heuristicMap('subject', sample), note: BASIC_DETECTION_NOTE };
    }
  }
  return { map: heuristicMap(kind, sample) };
}

/**
 * Builds the `kind` map for the current photo, saves it and gives it to the
 * renderer. Failures are recorded in the analysis store rather than thrown.
 */
export async function analyse(kind: AnalysisKind, renderer: Renderer): Promise<void> {
  const store = useAnalysisStore.getState();
  if (store.pending[kind]) return;
  const photoId = getCurrentPhotoId();
  if (!photoId) {
    store.setError(kind, 'Open a photo first.');
    return;
  }
  const jobs = useJobStore.getState();
  const jobId = jobs.start({ kind: 'ai', label: JOB_LABEL[kind] });
  store.setPending(kind, true);
  store.setError(kind, null);
  try {
    const { map, note } = await compute(kind, renderer);
    if (getCurrentPhotoId() === photoId) {
      await putAnalysisMap(photoId, kind, map);
      renderer.setAnalysisMap(kind, map);
      useAnalysisStore.getState().bump();
      if (note) useAnalysisStore.getState().setError(kind, note);
    }
    jobs.finish(jobId, 'done');
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : 'The analysis failed.';
    useAnalysisStore.getState().setError(kind, message);
    jobs.finish(jobId, 'error', message);
  } finally {
    useAnalysisStore.getState().setPending(kind, false);
  }
}

/**
 * Replaces the renderer's maps with the saved ones for the current photo (none if it
 * has none). Call it whenever a photo is opened or the GPU context is restored.
 */
export async function loadAnalysisMaps(renderer: Renderer): Promise<void> {
  renderer.clearAnalysisMaps();
  useAnalysisStore.getState().clearErrors();
  const photoId = getCurrentPhotoId();
  if (photoId) {
    for (const kind of ANALYSIS_KINDS) {
      const map = await getAnalysisMap(photoId, kind);
      // A newer open took over; it owns the maps now.
      if (getCurrentPhotoId() !== photoId) return;
      if (map) renderer.setAnalysisMap(kind, map);
    }
  }
  useAnalysisStore.getState().bump();
}

/** Makes sure the renderer has a `kind` map: from the database if saved, else computed. */
export async function ensureAnalysis(kind: AnalysisKind, renderer: Renderer): Promise<void> {
  const photoId = getCurrentPhotoId();
  const saved = photoId ? await getAnalysisMap(photoId, kind) : undefined;
  if (saved && getCurrentPhotoId() === photoId) {
    renderer.setAnalysisMap(kind, saved);
    useAnalysisStore.getState().bump();
    return;
  }
  await analyse(kind, renderer);
}
