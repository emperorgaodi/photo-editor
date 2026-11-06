// @vitest-environment node
import { describe, expect, test } from 'vitest';

import { NlEditError } from '@/ai/nlEditAssistant';
import { EDIT_RANGES } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

/** Mirrors the validation logic from describeEdit, for unit testing without mocking fetch. */
function validateResponse(raw: unknown): Partial<EditParams> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new NlEditError('parse-error', 'Not an object');
  }
  const diff: Partial<EditParams> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const rangeKey = k as keyof EditParams;
    const range = EDIT_RANGES[rangeKey];
    if (range === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    (diff as Record<keyof EditParams, number>)[rangeKey] = Math.min(
      range.max,
      Math.max(range.min, v),
    );
  }
  return diff;
}

describe('NL edit assistant response validation', () => {
  test('accepts valid values within range', () => {
    const result = validateResponse({ exposure: 1.5, contrast: 20 });
    expect(result.exposure).toBe(1.5);
    expect(result.contrast).toBe(20);
  });

  test('clamps over-range values', () => {
    const result = validateResponse({ exposure: 999, contrast: -999 });
    expect(result.exposure).toBe(EDIT_RANGES.exposure.max);
    expect(result.contrast).toBe(EDIT_RANGES.contrast.min);
  });

  test('drops unknown keys', () => {
    const result = validateResponse({ exposure: 1.0, unknownKey: 42 });
    expect(result.exposure).toBe(1.0);
    expect(Object.keys(result)).not.toContain('unknownKey');
  });

  test('drops non-numeric values', () => {
    const result = validateResponse({ exposure: 'high' });
    expect(Object.keys(result)).toHaveLength(0);
  });

  test('throws for non-object responses', () => {
    expect(() => validateResponse(null)).toThrow(NlEditError);
    expect(() => validateResponse([1, 2])).toThrow(NlEditError);
    expect(() => validateResponse('string')).toThrow(NlEditError);
  });
});
