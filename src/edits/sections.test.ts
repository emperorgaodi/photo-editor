import { expect, test } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { makeLocal } from '@/edits/mask';
import { createDefaultEdits } from '@/edits/ranges';
import { makeRedEyeSpot } from '@/edits/redEye';
import { withoutSections, type SwitchableEdits } from '@/edits/sections';

const params = {
  ...createDefaultEdits(false),
  exposure: 1,
  hslHueRed: 20,
  bwMixRed: 30,
  parametricShadows: 40,
};
const edits: SwitchableEdits = {
  params,
  curve: defaultChannelCurves(),
  locals: [makeLocal('radial')],
  redEye: [makeRedEyeSpot(0.5, 0.5, 0.05)],
};

test.each([
  ['basic', { params: { ...params, exposure: 0 } }],
  ['bwMix', { params: { ...params, bwMixRed: 0 } }],
  ['toneCurve', { params: { ...params, parametricShadows: 0 }, curve: undefined }],
  ['masks', { locals: [], redEye: [] }],
])('switching off %s leaves out that section and nothing else', (section, changed) => {
  expect(withoutSections(edits, [section])).toEqual({ ...edits, ...changed });
});

test.each([[[]], [['basic', 'masks']]])(
  'returns the same objects while nothing changes, so panning stays fast (%j)',
  (disabled: string[]) => {
    const first = withoutSections(edits, disabled);
    const again = withoutSections(edits, disabled);

    expect(again.params).toBe(first.params);
    expect(again.locals).toBe(first.locals);
    expect(withoutSections({ ...edits, params: { ...params } }, disabled).params).not.toBe(
      first.params,
    );
  },
);
