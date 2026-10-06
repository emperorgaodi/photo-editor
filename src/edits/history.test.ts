// @vitest-environment node
/**
 * History behaviour: coalescing within the window, the entry cap, and redo-tail
 * truncation — the idx18 acceptance.
 */
import { describe, expect, test } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import {
  canRedo,
  createHistory,
  currentSnapshot,
  HISTORY_CAP,
  jumpToHistory,
  pushHistory,
  redoHistory,
  undoHistory,
  type EditSnapshot,
} from '@/edits/history';
import { createDefaultEdits } from '@/edits/ranges';

/** A snapshot with `exposure` set to `value`, everything else default. */
function snap(value: number): EditSnapshot {
  return {
    params: { ...createDefaultEdits(false), exposure: value },
    geometry: IDENTITY_GEOMETRY,
    curve: defaultChannelCurves(),
    locals: [],
    retouch: [],
    redEye: [],
    patches: [],
  };
}

const base = createHistory(snap(0));

describe('pushHistory coalescing', () => {
  test('merges commits to the same key within the window into one entry', () => {
    let h = pushHistory(base, snap(0.1), 'Exposure +0.10', 'exposure', 1000);
    h = pushHistory(h, snap(0.2), 'Exposure +0.20', 'exposure', 1100); // +100ms, same key
    expect(h.entries).toHaveLength(2); // seed + one merged exposure entry
    expect(currentSnapshot(h).params.exposure).toBe(0.2);
  });

  test('does not merge past the window', () => {
    let h = pushHistory(base, snap(0.1), 'Exposure +0.10', 'exposure', 1000);
    h = pushHistory(h, snap(0.2), 'Exposure +0.20', 'exposure', 1400); // +400ms
    expect(h.entries).toHaveLength(3);
  });

  test('does not merge different keys', () => {
    let h = pushHistory(base, snap(0.1), 'Exposure +0.10', 'exposure', 1000);
    h = pushHistory(h, snap(0.1), 'Contrast +5', 'contrast', 1050);
    expect(h.entries).toHaveLength(3);
  });

  test('a null key never merges (discrete steps)', () => {
    let h = pushHistory(base, snap(0.1), 'Rotate right', null, 1000);
    h = pushHistory(h, snap(0.1), 'Rotate right', null, 1050);
    expect(h.entries).toHaveLength(3);
  });
});

describe('pushHistory cap and tail', () => {
  test('keeps at most HISTORY_CAP entries', () => {
    let h = base;
    for (let i = 0; i < HISTORY_CAP + 20; i++) {
      h = pushHistory(h, snap(i), `step ${i}`, null, i * 1000);
    }
    expect(h.entries).toHaveLength(HISTORY_CAP);
    expect(h.index).toBe(HISTORY_CAP - 1);
  });

  test('pushing after an undo drops the redo tail', () => {
    let h = pushHistory(base, snap(1), 'a', null, 1000);
    h = pushHistory(h, snap(2), 'b', null, 2000);
    h = undoHistory(h); // back to snap(1)
    h = pushHistory(h, snap(3), 'c', null, 3000);
    expect(h.entries.map((e) => e.label)).toEqual(['Open', 'a', 'c']);
    expect(canRedo(h)).toBe(false);
  });
});

describe('undo / redo / jump', () => {
  test('undo then redo returns to the same snapshot', () => {
    let h = pushHistory(base, snap(0.5), 'Exposure +0.50', 'exposure', 1000);
    h = undoHistory(h);
    expect(currentSnapshot(h).params.exposure).toBe(0);
    h = redoHistory(h);
    expect(currentSnapshot(h).params.exposure).toBe(0.5);
  });

  test('jumpTo selects an arbitrary entry and ignores out-of-range', () => {
    let h = pushHistory(base, snap(1), 'a', null, 1000);
    h = pushHistory(h, snap(2), 'b', null, 2000);
    expect(currentSnapshot(jumpToHistory(h, 0)).params.exposure).toBe(0);
    expect(jumpToHistory(h, 9).index).toBe(h.index); // out of range, unchanged
  });
});
