// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { createDefaultEdits } from '@/edits/ranges';
import { makeUserPreset } from '@/edits/presets';

const V1_KEY = 'photo-editor:presets';

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

test('presets saved before Lens Distortion was turned round are reversed exactly once', async () => {
  const params = { ...createDefaultEdits(false), lensDistortion: 30 };
  const v1 = JSON.stringify([makeUserPreset('Wide lens', params)]);
  localStorage.setItem(V1_KEY, v1);

  const first = (await import('@/store/presetStore')).usePresetStore;
  expect(first.getState().userPresets[0]!.params.lensDistortion).toBe(-30);
  first.getState().savePreset('Another', createDefaultEdits(false));

  vi.resetModules();
  const second = (await import('@/store/presetStore')).usePresetStore;
  expect(second.getState().userPresets.map((p) => p.params.lensDistortion)).toEqual([-30, 0]);
  expect(localStorage.getItem(V1_KEY), 'the old copy is untouched').toBe(v1);
});
