/**
 * UI state for the per-photo analysis maps (subject / sky / depth): which ones are
 * being computed, the last error per kind, and a counter bumped whenever a map is
 * loaded or replaced. Map changes are not part of the edit state, so the viewport
 * watches `version` to know it has to redraw. Session-only.
 */
import { create } from 'zustand';
import type { AnalysisKind } from '@/edits/analysis';

interface AnalysisState {
  /** Bumped whenever a map is loaded, replaced or cleared. */
  version: number;
  pending: Partial<Record<AnalysisKind, boolean>>;
  errors: Partial<Record<AnalysisKind, string>>;
  bump: () => void;
  setPending: (kind: AnalysisKind, pending: boolean) => void;
  /** Records a message for `kind`, or clears it with `null`. */
  setError: (kind: AnalysisKind, message: string | null) => void;
  /** Forgets every error (a different photo was opened). */
  clearErrors: () => void;
}

export const useAnalysisStore = create<AnalysisState>()((set) => ({
  version: 0,
  pending: {},
  errors: {},
  bump: () => set((state) => ({ version: state.version + 1 })),
  setPending: (kind, pending) =>
    set((state) => ({ pending: { ...state.pending, [kind]: pending } })),
  setError: (kind, message) =>
    set((state) => {
      const errors = { ...state.errors };
      if (message === null) delete errors[kind];
      else errors[kind] = message;
      return { errors };
    }),
  clearErrors: () => set({ errors: {} }),
}));
