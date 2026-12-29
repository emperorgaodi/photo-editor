import { expect, test } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { createDefaultEdits } from '@/edits/ranges';
import { withoutSections } from '@/edits/sections';

const params = { ...createDefaultEdits(false), exposure: 1, hslHueRed: 20 };
const curve = defaultChannelCurves();

test('resets only the sections that are switched off', () => {
  const result = withoutSections(params, curve, ['basic', 'toneCurve']);

  expect(result.params).toEqual({ ...params, exposure: 0 });
  expect(result.curve).toBeUndefined();
});

test.each([[[]], [['basic']]])(
  'returns the same settings while nothing changes, so panning stays fast (%j)',
  (disabled: string[]) => {
    const first = withoutSections(params, curve, disabled);

    expect(withoutSections(params, curve, disabled).params).toBe(first.params);
    expect(withoutSections({ ...params, exposure: 2 }, curve, disabled).params).not.toBe(
      first.params,
    );
  },
);
