// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aggregateProgress, type Job } from '@/store/jobStore';

function job(overrides: Partial<Job>): Job {
  return { id: 'j', kind: 'import', label: 'x', progress: 0, status: 'running', ...overrides };
}

describe('aggregateProgress', () => {
  it('counts only running jobs and averages their known progress', () => {
    const result = aggregateProgress([
      job({ id: 'a', progress: 0.2 }),
      job({ id: 'b', progress: 0.8 }),
      job({ id: 'c', progress: 1, status: 'done' }),
    ]);
    expect(result.active).toBe(2);
    expect(result.progress).toBeCloseTo(0.5);
  });

  it('reports indeterminate progress when no running job has a number', () => {
    const result = aggregateProgress([job({ progress: undefined })]);
    expect(result.active).toBe(1);
    expect(result.progress).toBeUndefined();
  });

  it('is empty when nothing is running', () => {
    expect(aggregateProgress([])).toEqual({ active: 0, progress: undefined });
  });
});
