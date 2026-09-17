// @vitest-environment node
/**
 * Presets: built-in looks are complete, valid parameter sets and user presets
 * capture what was passed.
 */
import { describe, expect, test } from 'vitest';
import { BUILT_IN_PRESETS, makeUserPreset } from '@/edits/presets';
import { createDefaultEdits, EDIT_KEYS, EDIT_RANGES } from '@/edits/ranges';

describe('BUILT_IN_PRESETS', () => {
  test('each preset has every field, in range, with a unique id', () => {
    const ids = new Set<string>();
    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.builtIn).toBe(true);
      expect(ids.has(preset.id)).toBe(false);
      ids.add(preset.id);
      for (const key of EDIT_KEYS) {
        const value = preset.params[key];
        expect(value).toBeGreaterThanOrEqual(EDIT_RANGES[key].min);
        expect(value).toBeLessThanOrEqual(EDIT_RANGES[key].max);
      }
    }
  });
});

describe('makeUserPreset', () => {
  test('captures the name and params and is deletable', () => {
    const params = { ...createDefaultEdits(false), exposure: 1 };
    const preset = makeUserPreset('My look', params);
    expect(preset.name).toBe('My look');
    expect(preset.params.exposure).toBe(1);
    expect(preset.builtIn).toBe(false);
    expect(preset.id.startsWith('user-')).toBe(true);
  });

  test('gives distinct ids to successive presets', () => {
    const a = makeUserPreset('a', createDefaultEdits(false));
    const b = makeUserPreset('b', createDefaultEdits(false));
    expect(a.id).not.toBe(b.id);
  });
});
