// @vitest-environment node
/**
 * Edit store behaviour: immutable updates (the acceptance criterion), clamping,
 * and reset. Zustand works fine in Node; no DOM needed.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { useEditStore } from '@/store/editStore';

beforeEach(() => useEditStore.getState().reset());

describe('editStore.setParam', () => {
  test('returns a new params object and leaves the old one untouched (acceptance)', () => {
    const before = useEditStore.getState().params;

    useEditStore.getState().setParam('exposure', 1.5);
    const after = useEditStore.getState().params;

    expect(after).not.toBe(before); // new object
    expect(before.exposure).toBe(0); // old snapshot unchanged
    expect(after.exposure).toBe(1.5);
  });

  test('changes only the named field', () => {
    useEditStore.getState().setParam('contrast', 40);
    const { contrast, exposure, saturation } = useEditStore.getState().params;
    expect(contrast).toBe(40);
    expect(exposure).toBe(0);
    expect(saturation).toBe(0);
  });

  test('clamps values to the field range', () => {
    useEditStore.getState().setParam('exposure', 999);
    expect(useEditStore.getState().params.exposure).toBe(5);
    useEditStore.getState().setParam('temperature', -500);
    expect(useEditStore.getState().params.temperature).toBe(-100);
  });

  test('reset restores every default', () => {
    useEditStore.getState().setParam('exposure', 2);
    useEditStore.getState().setParam('vibrance', 30);
    useEditStore.getState().reset();
    expect(useEditStore.getState().params).toEqual(
      expect.objectContaining({ exposure: 0, vibrance: 0 }),
    );
  });
});
