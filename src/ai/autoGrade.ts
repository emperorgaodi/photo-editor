/**
 * One-click auto-grade for flat images (issue #69).
 *
 * Two paths:
 * 1. If an Anthropic API key is set, asks Claude Haiku for a "balanced,
 *    natural starting grade" — the AI can use the full slider vocabulary.
 * 2. Fallback (no key / API error): histogram-based exposure + WB from
 *    autoToneAndWB, a mild contrast boost, and +10 vibrance — always works
 *    without a network call.
 */
import { describeEdit, getApiKey } from '@/ai/nlEditAssistant';
import { autoToneAndWB } from '@/edits/autoTone';
import type { EditParams } from '@/edits/types';

const AUTO_GRADE_PROMPT =
  'Produce a balanced, natural starting grade. Lift the shadows slightly, ' +
  'add mild contrast, bump clarity a touch, and set vibrance to around +15. ' +
  'Keep white balance natural. Return only values that need to move from defaults.';

/**
 * Returns an EditParams diff for a one-click auto-grade.
 *
 * @param pixels  A GPU histogram sample from `renderer.readHistogramSample()`.
 * @param current The photo's current params (used by the AI path for context).
 */
export async function autoGrade(
  pixels: ImageData,
  current: EditParams,
): Promise<Partial<EditParams>> {
  if (getApiKey()) {
    try {
      const diff = await describeEdit(AUTO_GRADE_PROMPT, current);
      if (Object.keys(diff).length > 0) return diff;
    } catch {
      // Fall through to the histogram-based fallback.
    }
  }
  return fallbackGrade(pixels);
}

/** Pure, deterministic fallback: histogram auto + mild adjustments. */
export function fallbackGrade(pixels: ImageData): Partial<EditParams> {
  const base = autoToneAndWB(pixels);
  return {
    ...base,
    contrast: (base.contrast ?? 0) + 15,
    vibrance: (base.vibrance ?? 0) + 10,
    clarity: (base.clarity ?? 0) + 8,
    shadows: (base.shadows ?? 0) + 10,
  };
}
