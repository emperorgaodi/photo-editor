import { describe, expect, test } from 'vitest';
import {
  clamp,
  decimalPlaces,
  dragValue,
  keyboardValue,
  parseTypedValue,
  snapToStep,
  valueToFraction,
  type SliderRange,
} from '@/ui/sliderMath';

const EXPOSURE: SliderRange = { min: -5, max: 5, step: 0.05 };
const PERCENT: SliderRange = { min: -100, max: 100, step: 1 };

describe('clamp', () => {
  test('bounds the value on both sides', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });
});

describe('decimalPlaces', () => {
  test('counts digits after the decimal point', () => {
    expect(decimalPlaces(1)).toBe(0);
    expect(decimalPlaces(0.05)).toBe(2);
    expect(decimalPlaces(0.001)).toBe(3);
  });

  test('handles exponential notation', () => {
    expect(decimalPlaces(1e-7)).toBe(7);
  });
});

describe('snapToStep', () => {
  test('snaps to the nearest step boundary', () => {
    expect(snapToStep(0.07, EXPOSURE)).toBe(0.05);
    expect(snapToStep(0.08, EXPOSURE)).toBe(0.1);
  });

  test('produces clean decimals rather than float dust', () => {
    // 0.1 + 0.2 in binary floating point is 0.30000000000000004.
    expect(snapToStep(0.1 + 0.2, EXPOSURE)).toBe(0.3);
  });

  test('clamps out-of-range input', () => {
    expect(snapToStep(99, EXPOSURE)).toBe(5);
    expect(snapToStep(-99, EXPOSURE)).toBe(-5);
  });

  test('falls back to the minimum for non-finite input', () => {
    expect(snapToStep(Number.NaN, EXPOSURE)).toBe(-5);
  });

  test('anchors steps at min, not at zero', () => {
    const offset: SliderRange = { min: 1, max: 10, step: 3 };
    expect(snapToStep(5, offset)).toBe(4);
  });
});

describe('keyboardValue', () => {
  test('arrows move exactly one step', () => {
    expect(keyboardValue('ArrowRight', false, 0, PERCENT)).toBe(1);
    expect(keyboardValue('ArrowLeft', false, 0, PERCENT)).toBe(-1);
    expect(keyboardValue('ArrowUp', false, 0, EXPOSURE)).toBe(0.05);
    expect(keyboardValue('ArrowDown', false, 0, EXPOSURE)).toBe(-0.05);
  });

  test('Shift+arrow moves ten steps', () => {
    expect(keyboardValue('ArrowRight', true, 0, PERCENT)).toBe(10);
    expect(keyboardValue('ArrowDown', true, 0, EXPOSURE)).toBe(-0.5);
  });

  test('PageUp/PageDown move ten steps regardless of Shift', () => {
    expect(keyboardValue('PageUp', false, 0, PERCENT)).toBe(10);
    expect(keyboardValue('PageDown', false, 0, PERCENT)).toBe(-10);
  });

  test('Home and End jump to the range ends', () => {
    expect(keyboardValue('Home', false, 0, PERCENT)).toBe(-100);
    expect(keyboardValue('End', false, 0, PERCENT)).toBe(100);
  });

  test('clamps at the ends instead of overshooting', () => {
    expect(keyboardValue('ArrowRight', true, 95, PERCENT)).toBe(100);
  });

  test('returns null for keys it does not handle', () => {
    expect(keyboardValue('Enter', false, 0, PERCENT)).toBeNull();
    expect(keyboardValue('a', false, 0, PERCENT)).toBeNull();
  });
});

describe('dragValue', () => {
  test('a full-track drag covers the full range', () => {
    expect(dragValue(-100, 200, 200, PERCENT, false)).toBe(100);
  });

  test('Shift makes the same drag ten times finer', () => {
    const coarse = dragValue(0, 100, 200, PERCENT, false);
    const fine = dragValue(0, 100, 200, PERCENT, true);
    expect(coarse).toBe(100);
    expect(fine).toBe(10);
  });

  test('negative delta moves the value down', () => {
    expect(dragValue(0, -50, 200, PERCENT, false)).toBe(-50);
  });

  test('a zero-width track leaves the value untouched', () => {
    expect(dragValue(42, 100, 0, PERCENT, false)).toBe(42);
  });
});

describe('valueToFraction', () => {
  test('maps the range onto 0..1', () => {
    expect(valueToFraction(-100, PERCENT)).toBe(0);
    expect(valueToFraction(0, PERCENT)).toBe(0.5);
    expect(valueToFraction(100, PERCENT)).toBe(1);
  });

  test('never leaves 0..1 for out-of-range values', () => {
    expect(valueToFraction(500, PERCENT)).toBe(1);
    expect(valueToFraction(-500, PERCENT)).toBe(0);
  });
});

describe('parseTypedValue', () => {
  test('accepts plain and signed numbers', () => {
    expect(parseTypedValue('25', PERCENT)).toBe(25);
    expect(parseTypedValue('-25', PERCENT)).toBe(-25);
    expect(parseTypedValue('+25', PERCENT)).toBe(25);
    expect(parseTypedValue('  10  ', PERCENT)).toBe(10);
  });

  test('snaps and clamps what it accepts', () => {
    expect(parseTypedValue('0.07', EXPOSURE)).toBe(0.05);
    expect(parseTypedValue('999', PERCENT)).toBe(100);
  });

  test('rejects anything that is not a finite number', () => {
    expect(parseTypedValue('', PERCENT)).toBeNull();
    expect(parseTypedValue('abc', PERCENT)).toBeNull();
    expect(parseTypedValue('12px', PERCENT)).toBeNull();
    expect(parseTypedValue('Infinity', PERCENT)).toBeNull();
  });
});
