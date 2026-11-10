// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { useToolStore } from '@/store/toolStore';

const tool = () => useToolStore.getState();
const dab = (x: number, stroke = false) => ({ x, y: 0.5, radius: 0.05, erase: false, stroke });

beforeEach(() => {
  tool().stopRemove();
  tool().stopFill();
});

describe('Remove tool state', () => {
  it('turns the other canvas tools off when it starts', () => {
    tool().startFill();
    tool().startRemove();
    expect(tool().isRemoving).toBe(true);
    expect(tool().isFilling).toBe(false);
  });

  it('is turned off, and its strokes dropped, when another tool starts', () => {
    for (const start of [
      tool().startFill,
      tool().startRetouch,
      tool().startRedEye,
      tool().startBrushMask,
      tool().startCrop,
      tool().startMaskColorPick,
      tool().startWhiteBalancePick,
      () => tool().startTAT(),
    ]) {
      tool().startRemove();
      tool().addRemoveDab(dab(0.1, true));
      start();
      expect(tool().isRemoving).toBe(false);
      expect(tool().removeDabs).toEqual([]);
    }
  });

  it('starting it clears strokes left over from before', () => {
    tool().startRemove();
    tool().addRemoveDab(dab(0.2, true));
    tool().stopRemove();
    tool().startRemove();
    expect(tool().removeDabs).toEqual([]);
  });

  it('clamps the brush size like the other tools', () => {
    tool().setRemoveRadius(5);
    expect(tool().removeRadius).toBe(0.5);
    tool().setRemoveRadius(0);
    expect(tool().removeRadius).toBe(0.005);
  });

  it('undoes one stroke at a time and can clear everything', () => {
    tool().startRemove();
    tool().addRemoveDab(dab(0.1, true));
    tool().addRemoveDab(dab(0.2));
    tool().addRemoveDab(dab(0.3, true));
    tool().addRemoveDab(dab(0.4));
    tool().undoRemoveStroke();
    expect(tool().removeDabs.map((d) => d.x)).toEqual([0.1, 0.2]);
    tool().undoRemoveStroke();
    expect(tool().removeDabs).toEqual([]);
    tool().undoRemoveStroke(); // nothing left: harmless
    tool().addRemoveDab(dab(0.5, true));
    tool().clearRemoveDabs();
    expect(tool().removeDabs).toEqual([]);
    expect(tool().isRemoving).toBe(true);
  });
});
