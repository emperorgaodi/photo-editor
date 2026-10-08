import { create } from 'zustand';
import type { HistogramBins } from '@/ui/histogramMath';

interface HistStore {
  bins: HistogramBins | null;
  setBins: (bins: HistogramBins | null) => void;
}

export const useHistStore = create<HistStore>((set) => ({
  bins: null,
  setBins: (bins) => set({ bins }),
}));
