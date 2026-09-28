/**
 * Lightroom / Camera Raw preset import (M6). Parses an Adobe `.xmp` develop
 * preset (the `crs:` namespace) and maps its settings to this app's `EditParams`.
 * Pure and framework-free (ARCHITECTURE §1) — the caller reads the file text and
 * saves the result as a user preset.
 *
 * It's a faithful approximation, not a pixel match: only settings with an
 * equivalent here are mapped. Skipped: white-balance temperature (Lightroom
 * stores Kelvin for RAW, which doesn't map to our normalised offset), the point
 * tone curve (presets here don't carry curves yet), masks, lens/profile
 * corrections and camera profiles. Values are scaled to our ranges and clamped.
 */
import { clampToRange } from '@/edits/ranges';
import type { EditParams, EditKey } from '@/edits/types';

/** Reads all `crs:Key="value"` attributes from the XMP into a map. */
function parseAttributes(xml: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /crs:([A-Za-z0-9]+)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) attrs.set(m[1]!, m[2]!);
  return attrs;
}

/** The preset's display name, from `<crs:Name>`, or a fallback. */
function parseName(xml: string): string {
  const m = /<crs:Name>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/.exec(xml);
  return m?.[1]?.trim() || 'Imported preset';
}

/** Number from a Lightroom value like "+22" / "-0.64" / "5185"; NaN-safe. */
function num(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
}

/** The eight HSL band suffixes, shared by Lightroom and this app. */
const BANDS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'] as const;

/**
 * Parses a Lightroom `.xmp` preset into a partial `EditParams` (only the fields
 * it could map) plus the preset name. Unmapped/zero fields are simply omitted.
 */
export function parseLightroomXmp(xml: string): { name: string; params: Partial<EditParams> } {
  const a = parseAttributes(xml);
  const out: Partial<EditParams> = {};

  /** Maps one crs key → one EditKey, optionally scaled, clamped to our range. */
  const map = (crsKey: string, editKey: EditKey, scale = 1): void => {
    const v = num(a.get(crsKey));
    if (v === undefined) return;
    out[editKey] = clampToRange(editKey, v * scale);
  };

  // Tone (2012 process). Lightroom and our ranges are both roughly -100..100,
  // except exposure (EV) and sharpness (0..150 -> 0..100).
  map('Exposure2012', 'exposure');
  map('Contrast2012', 'contrast');
  map('Highlights2012', 'highlights');
  map('Shadows2012', 'shadows');
  map('Whites2012', 'whites');
  map('Blacks2012', 'blacks');
  map('Texture', 'texture');
  map('Clarity2012', 'clarity');
  map('Dehaze', 'dehaze');
  map('Vibrance', 'vibrance');
  map('Saturation', 'saturation');
  map('Tint', 'tint', 100 / 150); // LR tint is -150..150
  map('Sharpness', 'sharpness', 100 / 150); // LR sharpness is 0..150
  map('LuminanceSmoothing', 'noiseReduction');
  map('ParametricHighlights', 'parametricHighlights');
  map('ParametricLights', 'parametricLights');
  map('ParametricDarks', 'parametricDarks');
  map('ParametricShadows', 'parametricShadows');
  map('GrainAmount', 'grainAmount');
  map('PostCropVignetteAmount', 'vignetteAmount');

  // HSL per band (hue/sat/luminance) — identical band names and -100..100 range.
  for (const band of BANDS) {
    map(`HueAdjustment${band}`, `hslHue${band}` as EditKey);
    map(`SaturationAdjustment${band}`, `hslSat${band}` as EditKey);
    map(`LuminanceAdjustment${band}`, `hslLum${band}` as EditKey);
  }

  // Colour grading: prefer the modern ColorGrade* fields, fall back to the older
  // SplitToning* ones. Hue 0..360, sat 0..100, lum -100..100 — all match.
  const grade = (
    region: 'Shadow' | 'Mid' | 'High',
    hueKeys: string[],
    satKeys: string[],
    lumKey: string,
  ): void => {
    const first = (keys: string[]) => keys.map((k) => num(a.get(k))).find((n) => n !== undefined);
    const hue = first(hueKeys);
    const sat = first(satKeys);
    const lum = num(a.get(lumKey));
    const hueKey = `grade${region}Hue` as EditKey;
    const satKey = `grade${region}Sat` as EditKey;
    const editLumKey = `grade${region}Lum` as EditKey;
    if (hue !== undefined) out[hueKey] = clampToRange(hueKey, hue);
    if (sat !== undefined) out[satKey] = clampToRange(satKey, sat);
    if (lum !== undefined) out[editLumKey] = clampToRange(editLumKey, lum);
  };
  grade(
    'Shadow',
    ['ColorGradeShadowHue', 'SplitToningShadowHue'],
    ['ColorGradeShadowSat', 'SplitToningShadowSaturation'],
    'ColorGradeShadowLum',
  );
  grade('Mid', ['ColorGradeMidtoneHue'], ['ColorGradeMidtoneSat'], 'ColorGradeMidtoneLum');
  grade(
    'High',
    ['ColorGradeHighlightHue', 'SplitToningHighlightHue'],
    ['ColorGradeHighlightSat', 'SplitToningHighlightSaturation'],
    'ColorGradeHighlightLum',
  );

  // Monochrome preset -> drop saturation.
  if ((a.get('ConvertToGrayscale') ?? '').toLowerCase() === 'true') {
    out.saturation = clampToRange('saturation', -100);
  }

  return { name: parseName(xml), params: out };
}
