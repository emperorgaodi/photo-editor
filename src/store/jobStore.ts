/**
 * A single place for long-running background work (M6): imports, batch exports
 * and, later, AI inference. Producers register a job, report progress, and mark
 * it done; a top-bar pill reads the aggregate and offers cancel. Session-only.
 *
 * Producers keep their own domain logic — this store only tracks status so the
 * user has one view of everything in flight.
 */
import { create } from 'zustand';

/** What a job is doing (for the pill label/grouping). */
export type JobKind = 'import' | 'thumbnail' | 'export' | 'ai' | 'fill';

/** A job's lifecycle state. */
export type JobStatus = 'running' | 'done' | 'error' | 'cancelled';

/** One tracked unit of background work. */
export interface Job {
  id: string;
  kind: JobKind;
  /** Human-readable label, e.g. "Importing photos". */
  label: string;
  /** 0..1; may be indeterminate (undefined) before the total is known. */
  progress: number | undefined;
  status: JobStatus;
  /** Error message when `status === 'error'`. */
  error?: string;
  /** Cancels the job, if it can be cancelled. */
  cancel?: () => void;
}

/** The aggregate the pill shows: how many are active and their mean progress. */
export interface JobAggregate {
  active: number;
  /** Mean progress across active jobs (0..1), or undefined if all indeterminate. */
  progress: number | undefined;
}

/** Summarises running jobs for the pill (pure, unit-tested). */
export function aggregateProgress(jobs: readonly Job[]): JobAggregate {
  const running = jobs.filter((j) => j.status === 'running');
  const known = running.filter((j) => j.progress !== undefined);
  const progress =
    known.length > 0
      ? known.reduce((sum, j) => sum + (j.progress ?? 0), 0) / known.length
      : undefined;
  return { active: running.length, progress };
}

let nextId = 0;

interface JobState {
  jobs: Job[];
  /** Registers a running job and returns its id. */
  start: (job: { kind: JobKind; label: string; cancel?: () => void }) => string;
  /** Merges a patch (usually `progress`) onto a job. */
  update: (id: string, patch: Partial<Pick<Job, 'progress' | 'label'>>) => void;
  /** Marks a job finished. Non-error terminal states are auto-cleared shortly after. */
  finish: (id: string, status: Exclude<JobStatus, 'running'>, error?: string) => void;
  /** Cancels a running job via its `cancel` callback (which should call `finish`). */
  cancel: (id: string) => void;
  /** Removes all non-running jobs (e.g. after the user dismisses errors). */
  clearFinished: () => void;
}

/** How long a completed/cancelled job lingers before auto-removal, ms. */
const CLEAR_DELAY_MS = 2000;

export const useJobStore = create<JobState>()((set, get) => ({
  jobs: [],
  start: ({ kind, label, cancel }) => {
    const id = `job-${nextId++}`;
    const job: Job = { id, kind, label, progress: 0, status: 'running', cancel };
    set((state) => ({ jobs: [...state.jobs, job] }));
    return id;
  },
  update: (id, patch) => {
    set((state) => ({
      jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)),
    }));
  },
  finish: (id, status, error) => {
    set((state) => ({
      jobs: state.jobs.map((j) =>
        j.id === id ? { ...j, status, error, progress: status === 'done' ? 1 : j.progress } : j,
      ),
    }));
    // Errors stay until dismissed; success/cancel clear themselves.
    if (status !== 'error') {
      setTimeout(() => {
        set((state) => ({ jobs: state.jobs.filter((j) => j.id !== id) }));
      }, CLEAR_DELAY_MS);
    }
  },
  cancel: (id) => {
    get()
      .jobs.find((j) => j.id === id)
      ?.cancel?.();
  },
  clearFinished: () => set((state) => ({ jobs: state.jobs.filter((j) => j.status === 'running') })),
}));
