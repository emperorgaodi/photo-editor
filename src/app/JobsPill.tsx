/**
 * The background-jobs pill (M6): a compact top-bar indicator of everything in
 * flight (imports, exports, later AI). Shows the active count and aggregate
 * progress; clicking opens a list with per-job progress, cancel and error
 * dismissal. Renders nothing when there are no jobs. Draft copy pending owner
 * sign-off.
 */
import { useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { aggregateProgress, useJobStore } from '@/store/jobStore';

/** Formats a 0..1 progress as a whole percent, or an ellipsis if unknown. */
function formatProgress(progress: number | undefined): string {
  return progress === undefined ? '…' : `${Math.round(progress * 100)}%`;
}

export function JobsPill() {
  const jobs = useJobStore((state) => state.jobs);
  const cancel = useJobStore((state) => state.cancel);
  const clearFinished = useJobStore((state) => state.clearFinished);
  const [isOpen, setIsOpen] = useState(false);

  if (jobs.length === 0) return null;

  const { active, progress } = aggregateProgress(jobs);
  const hasError = jobs.some((j) => j.status === 'error');
  const summary = active > 0 ? `${active} · ${formatProgress(progress)}` : hasError ? '!' : '✓';

  return (
    <div className={styles.jobsPillWrap}>
      <button
        type="button"
        className={styles.textButton}
        aria-expanded={isOpen}
        aria-label="Background jobs"
        data-error={hasError}
        onClick={() => setIsOpen((open) => !open)}
      >
        ⚙ {summary}
      </button>
      {isOpen && (
        <div className={styles.jobsList} role="dialog" aria-label="Background jobs">
          <ul>
            {jobs.map((job) => (
              <li key={job.id} className={styles.jobRow}>
                <span className={styles.jobLabel}>{job.label}</span>
                <span className={styles.jobStatus}>
                  {job.status === 'running' ? formatProgress(job.progress) : null}
                  {job.status === 'done' ? '✓' : null}
                  {job.status === 'cancelled' ? 'cancelled' : null}
                  {job.status === 'error' ? (job.error ?? 'error') : null}
                </span>
                {job.status === 'running' && job.cancel && (
                  <button type="button" className={styles.geoButton} onClick={() => cancel(job.id)}>
                    Cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
          {jobs.some((j) => j.status !== 'running') && (
            <button type="button" className={styles.geoButton} onClick={clearFinished}>
              Clear finished
            </button>
          )}
        </div>
      )}
    </div>
  );
}
