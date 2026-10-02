/**
 * Training data opt-in toggles.
 *
 * Controls whether the user's editing and culling activity in the library
 * contributes to improving the style model. Both default to OFF — the user
 * must explicitly enable them. Persisted via safeStorage so the preference
 * survives reloads.
 */
import { create } from 'zustand';
import { safeStorage } from '@/store/safeStorage';

const STORAGE_KEY = 'photo-editor:training';

interface TrainingFlags {
  editTraining: boolean;
  cullTraining: boolean;
}

const DEFAULTS: TrainingFlags = { editTraining: false, cullTraining: false };

function load(): TrainingFlags {
  const raw = safeStorage.getItem(STORAGE_KEY);
  if (!raw) return { ...DEFAULTS };
  try {
    const parsed = JSON.parse(raw) as Partial<TrainingFlags>;
    return {
      editTraining: parsed.editTraining === true,
      cullTraining: parsed.cullTraining === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function persist(flags: TrainingFlags): void {
  safeStorage.setItem(STORAGE_KEY, JSON.stringify(flags));
}

interface TrainingState extends TrainingFlags {
  setEditTraining: (enabled: boolean) => void;
  setCullTraining: (enabled: boolean) => void;
}

export const useTrainingStore = create<TrainingState>()((set) => ({
  ...load(),
  setEditTraining: (enabled) =>
    set((state) => {
      const next = { ...state, editTraining: enabled };
      persist({ editTraining: next.editTraining, cullTraining: next.cullTraining });
      return { editTraining: enabled };
    }),
  setCullTraining: (enabled) =>
    set((state) => {
      const next = { ...state, cullTraining: enabled };
      persist({ editTraining: next.editTraining, cullTraining: next.cullTraining });
      return { cullTraining: enabled };
    }),
}));
