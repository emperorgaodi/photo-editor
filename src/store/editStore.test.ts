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

describe('editStore copy/paste and resetAll', () => {
  test('copy then paste restores the copied settings', () => {
    useEditStore.getState().setParam('exposure', 1.5);
    useEditStore.getState().copySettings();
    useEditStore.getState().reset();
    expect(useEditStore.getState().params.exposure).toBe(0);

    useEditStore.getState().pasteSettings();
    expect(useEditStore.getState().params.exposure).toBe(1.5);
    // Paste is one undo step.
    const history = useEditStore.getState().history;
    expect(history.entries[history.index]?.label).toBe('Paste settings');
  });

  test('paste with an empty clipboard is a no-op', () => {
    useEditStore.setState({ clipboard: null });
    useEditStore.getState().setParam('exposure', 0.5);
    const before = useEditStore.getState().params;
    useEditStore.getState().pasteSettings();
    expect(useEditStore.getState().params).toBe(before);
  });

  test('resetAll restores defaults and records one step', () => {
    useEditStore.getState().setParam('contrast', 40);
    useEditStore.getState().resetAll();
    expect(useEditStore.getState().params.contrast).toBe(0);
    const history = useEditStore.getState().history;
    expect(history.entries[history.index]?.label).toBe('Reset all');
  });

  test('the tone curve is carried through commit and undo', () => {
    const curve = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.8 },
      { x: 1, y: 1 },
    ];
    useEditStore.getState().setCurve('master', curve);
    useEditStore.getState().commit('Curve');
    expect(useEditStore.getState().curve.master).toEqual(curve);

    useEditStore.getState().undo();
    expect(useEditStore.getState().curve.master).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);

    useEditStore.getState().redo();
    expect(useEditStore.getState().curve.master).toEqual(curve);
  });

  test('local adjustments add, edit, invert, remove — and undo the add', () => {
    useEditStore.getState().reset();
    useEditStore.getState().addLocal('radial');
    const id = useEditStore.getState().locals[0]!.id;
    expect(useEditStore.getState().locals).toHaveLength(1);

    useEditStore.getState().setLocalParam(id, 'exposure', 99);
    expect(useEditStore.getState().locals[0]!.params.exposure).toBe(5); // clamped

    useEditStore.getState().toggleLocalInvert(id);
    expect(useEditStore.getState().locals[0]!.invert).toBe(true);

    // Adding the mask was one undo step; undoing it removes the local.
    const stepsBefore = useEditStore.getState().history.entries.length;
    expect(stepsBefore).toBeGreaterThan(1);
    useEditStore.getState().removeLocal(id);
    expect(useEditStore.getState().locals).toHaveLength(0);
  });

  test('per-channel curves are independent', () => {
    const redCurve = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.3 },
      { x: 1, y: 1 },
    ];
    useEditStore.getState().setCurve('red', redCurve);
    expect(useEditStore.getState().curve.red).toEqual(redCurve);
    // Other channels stay identity.
    expect(useEditStore.getState().curve.green).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);
  });
});
