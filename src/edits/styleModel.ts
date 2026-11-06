/**
 * Style model: applies the owner's learned editing style to a new photo.
 *
 * The model is a ridge regressor trained on before/after image pairs. It
 * predicts per-photo tone adjustments (highlights/shadows/whites/blacks/WB)
 * from the original image's histogram features, on top of a constant preset
 * centroid (the owner's average slider values across 67 presets).
 *
 * The model JSON is loaded from `public/style_model.json` when available.
 * If missing, `applyMyStyle` falls back to the static "My Style" preset.
 */
import { createDefaultEdits } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

interface Regressor {
  coef: number[];
  intercept: number;
  r2: number;
}

interface StyleModelData {
  version: number;
  trainedOn: number;
  presetCentroid: Partial<EditParams>;
  regressors: Record<string, Regressor>;
  featureNames: string[];
}

let cachedModel: StyleModelData | null | undefined;

async function loadModel(): Promise<StyleModelData | null> {
  if (cachedModel !== undefined) return cachedModel;
  try {
    const resp = await fetch('/style_model.json');
    if (!resp.ok) {
      cachedModel = null;
      return null;
    }
    cachedModel = (await resp.json()) as StyleModelData;
    return cachedModel;
  } catch {
    cachedModel = null;
    return null;
  }
}

function extractFeatures(pixels: ImageData): number[] {
  const { data, width, height } = pixels;
  const n = width * height;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    r[i] = data[i * 4]! / 255;
    g[i] = data[i * 4 + 1]! / 255;
    b[i] = data[i * 4 + 2]! / 255;
  }

  const stats = (arr: Float32Array) => {
    const sorted = Float32Array.from(arr).sort();
    const mean = arr.reduce((a, v) => a + v, 0) / arr.length;
    let variance = 0;
    for (let i = 0; i < arr.length; i++) variance += (arr[i]! - mean) ** 2;
    const std = Math.sqrt(variance / arr.length);
    const pct = (p: number) => sorted[Math.floor(p * (sorted.length - 1))]!;
    return [mean, std, pct(0.05), pct(0.25), pct(0.5), pct(0.75), pct(0.95)];
  };

  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = 0.2126 * r[i]! + 0.7152 * g[i]! + 0.0722 * b[i]!;

  return [...stats(r), ...stats(g), ...stats(b), ...stats(lum)];
}

function predict(regressor: Regressor, features: number[]): number {
  let val = regressor.intercept;
  for (let i = 0; i < regressor.coef.length && i < features.length; i++) {
    val += regressor.coef[i]! * features[i]!;
  }
  return val;
}

/**
 * Generate EditParams that apply the owner's style to the given source pixels.
 * Falls back to the static "My Style" centroid if the model isn't available.
 */
export async function applyMyStyle(sourcePixels?: ImageData): Promise<EditParams> {
  const base = createDefaultEdits(false);
  const model = await loadModel();

  const centroid: Partial<EditParams> = model?.presetCentroid ?? {
    temperature: 3,
    tint: 10,
    highlights: -53,
    shadows: 40,
    whites: -44,
    blacks: 38,
    clarity: -2,
    dehaze: -3,
    vibrance: 13,
    saturation: 14,
  };

  const result = { ...base, ...centroid };

  if (model && sourcePixels) {
    const features = extractFeatures(sourcePixels);
    // ponytail: luminance deltas [0,1] → slider units via ×200 scale factor
    const scale = 200;

    if (model.regressors['highlights']?.r2 && model.regressors['highlights'].r2 > 0.05) {
      result.highlights = Math.round(
        (centroid.highlights ?? 0) + predict(model.regressors['highlights'], features) * scale,
      );
    }
    if (model.regressors['shadows']?.r2 && model.regressors['shadows'].r2 > 0.05) {
      result.shadows = Math.round(
        (centroid.shadows ?? 0) + predict(model.regressors['shadows'], features) * scale,
      );
    }
    if (model.regressors['lights']?.r2 && model.regressors['lights'].r2 > 0.05) {
      result.whites = Math.round(
        (centroid.whites ?? 0) + predict(model.regressors['lights'], features) * scale,
      );
    }
    if (model.regressors['darks']?.r2 && model.regressors['darks'].r2 > 0.05) {
      result.blacks = Math.round(
        (centroid.blacks ?? 0) + predict(model.regressors['darks'], features) * scale,
      );
    }
    if (model.regressors['wb_proxy']?.r2 && model.regressors['wb_proxy'].r2 > 0.05) {
      const wbDelta = predict(model.regressors['wb_proxy'], features) * 100;
      result.temperature = Math.round((centroid.temperature ?? 0) + wbDelta);
    }
  }

  return result;
}

export async function isStyleModelAvailable(): Promise<boolean> {
  return (await loadModel()) !== null;
}
