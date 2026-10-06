/**
 * Undo/redo history as pure functions over immutable snapshots. Framework-free
 * (ARCHITECTURE §1); the store holds a `History` and calls these.
 *
 * A snapshot captures the whole edit state (params + geometry). History pushes on
 * the Slider's `onCommit` boundary — never per `onChange` — and commits to the
 * same parameter within 300 ms merge into one entry, so holding an arrow key is a
 * single undo step. Capped at 100 entries (ARCHITECTURE §"Undo coalescing").
 */
import type { ChannelCurves } from '@/edits/curve';
import type { LocalAdjustment } from '@/edits/mask';
import type { RetouchSpot } from '@/edits/retouch';
import type { RedEyeSpot } from '@/edits/redEye';
import type { RasterPatch } from '@/edits/patch';
import type { Geometry } from '@/edits/geometry';
import type { EditParams } from '@/edits/types';

/** The full edit state at one point in time. */
export interface EditSnapshot {
  params: EditParams;
  geometry: Geometry;
  /** Tone curve: master + per-channel R/G/B control points (identity = no change). */
  curve: ChannelCurves;
  /** Local adjustments (masked edits). */
  locals: LocalAdjustment[];
  /** Retouch spots (heal/clone). */
  retouch: RetouchSpot[];
  /** Raster patches (content-aware fill). */
  patches: RasterPatch[];
  /** Red-eye correction spots. */
  redEye: RedEyeSpot[];
}

/** One undoable step. */
export interface HistoryEntry {
  snapshot: EditSnapshot;
  /** Human label, e.g. "Exposure +0.50". */
  label: string;
  /** Parameter key for coalescing, or null for a discrete step that never merges. */
  key: string | null;
  /** Timestamp (ms) used for the coalescing window. */
  time: number;
}

export interface History {
  entries: HistoryEntry[];
  /** Index of the current entry within `entries`. */
  index: number;
}

/** Largest number of steps kept; older ones fall off the bottom. */
export const HISTORY_CAP = 100;
/** Commits to the same key within this window merge into one entry. */
export const COALESCE_MS = 300;

/** A fresh history seeded with the initial snapshot. */
export function createHistory(snapshot: EditSnapshot, label = 'Open'): History {
  return { entries: [{ snapshot, label, key: null, time: 0 }], index: 0 };
}

/**
 * Records a snapshot. Merges with the current entry when it shares a non-null key
 * within the coalescing window and we are at the tip; otherwise drops any redo
 * tail, appends, and enforces the cap.
 */
export function pushHistory(
  history: History,
  snapshot: EditSnapshot,
  label: string,
  key: string | null,
  time: number,
): History {
  const atTip = history.index === history.entries.length - 1;
  const last = history.entries[history.index];
  const canMerge = atTip && key !== null && last?.key === key && time - last.time < COALESCE_MS;

  const kept = history.entries.slice(0, canMerge ? history.index : history.index + 1);
  kept.push({ snapshot, label, key, time });
  const capped = kept.length > HISTORY_CAP ? kept.slice(kept.length - HISTORY_CAP) : kept;
  return { entries: capped, index: capped.length - 1 };
}

export function canUndo(history: History): boolean {
  return history.index > 0;
}

export function canRedo(history: History): boolean {
  return history.index < history.entries.length - 1;
}

/** Moves back one step (no-op at the start). */
export function undoHistory(history: History): History {
  return canUndo(history) ? { ...history, index: history.index - 1 } : history;
}

/** Moves forward one step (no-op at the tip). */
export function redoHistory(history: History): History {
  return canRedo(history) ? { ...history, index: history.index + 1 } : history;
}

/** Jumps to an arbitrary entry (ignored if out of range). */
export function jumpToHistory(history: History, index: number): History {
  return index >= 0 && index < history.entries.length ? { ...history, index } : history;
}

/** The snapshot at the current index. */
export function currentSnapshot(history: History): EditSnapshot {
  const entry = history.entries[history.index];
  if (!entry) throw new Error('History is empty.');
  return entry.snapshot;
}
