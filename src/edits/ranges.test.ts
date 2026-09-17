// @vitest-environment node
/**
 * Guards the range table against drift: every field is defined once, groups only
 * reference real keys, and defaults are in range.
 */
import { describe, expect, test } from 'vitest';
import {
  clampToRange,
  createDefaultEdits,
  EDIT_GROUPS,
  EDIT_KEYS,
  EDIT_RANGES,
} from '@/edits/ranges';

describe('EDIT_RANGES / EDIT_GROUPS', () => {
  test('every field is placed in exactly one group, and groups reference only real keys', () => {
    const grouped = EDIT_GROUPS.flatMap((group) => group.fields.map((field) => field.key));
    expect(new Set(grouped).size).toBe(grouped.length); // no duplicates
    expect([...grouped].sort()).toEqual([...EDIT_KEYS].sort()); // exact cover
  });

  test('each default sits within its own range', () => {
    for (const key of EDIT_KEYS) {
      const { min, max, default: value } = EDIT_RANGES[key];
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    }
  });

  test('clampToRange keeps values inside the bounds', () => {
    expect(clampToRange('exposure', 10)).toBe(5);
    expect(clampToRange('exposure', -10)).toBe(-5);
    expect(clampToRange('contrast', 42)).toBe(42);
  });

  test('createDefaultEdits produces every field at its default', () => {
    const defaults = createDefaultEdits(false);
    for (const key of EDIT_KEYS) expect(defaults[key]).toBe(EDIT_RANGES[key].default);
    expect(Object.keys(defaults).sort()).toEqual([...EDIT_KEYS].sort());
  });
});
