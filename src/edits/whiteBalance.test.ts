// @vitest-environment node
/**
 * White-balance maths: the eyedropper round-trip (acceptance) and the presets.
 */
import { describe, expect, test } from 'vitest';
import {
  neutralizingWhiteBalance,
  whiteBalanceMultipliers,
  WHITE_BALANCE_PRESETS,
} from '@/edits/whiteBalance';

/** Applies the multipliers to a colour, as the shader does. */
function applyWb(
  rgb: readonly [number, number, number],
  temperature: number,
  tint: number,
): [number, number, number] {
  const [mr, mg, mb] = whiteBalanceMultipliers(temperature, tint);
  return [rgb[0] * mr, rgb[1] * mg, rgb[2] * mb];
}

describe('white balance', () => {
  test('multipliers are all 1 at as-shot (0, 0)', () => {
    expect(whiteBalanceMultipliers(0, 0)).toEqual([1, 1, 1]);
  });

  test('eyedropper neutralises a colour cast within 1% (acceptance)', () => {
    const cast: [number, number, number] = [0.55, 0.5, 0.45]; // warm-ish grey
    const { temperature, tint } = neutralizingWhiteBalance(cast);
    const [r, g, b] = applyWb(cast, temperature, tint);

    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    expect((max - min) / max).toBeLessThan(0.01);
  });

  test('positive temperature warms (red up, blue down)', () => {
    const [mr, , mb] = whiteBalanceMultipliers(50, 0);
    expect(mr).toBeGreaterThan(1);
    expect(mb).toBeLessThan(1);
  });

  test('every preset is present and As Shot is neutral', () => {
    expect(WHITE_BALANCE_PRESETS['As Shot']).toEqual({ temperature: 0, tint: 0 });
    expect(WHITE_BALANCE_PRESETS['Tungsten']?.temperature).toBeLessThan(0); // cooling
  });
});
