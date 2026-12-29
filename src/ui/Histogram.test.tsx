// @vitest-environment jsdom
import { act, render, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { Renderer } from '@/engine/renderer';
import { useEditStore } from '@/store/editStore';
import { useUiStore } from '@/store/uiStore';
import { useViewStore } from '@/store/viewStore';
import { Histogram } from '@/ui/Histogram';

test('redraws without a section as soon as it is switched off', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  const readHistogramSample = vi.fn<Renderer['readHistogramSample']>(() => null);
  useViewStore.setState({ image: { width: 10, height: 10 } });
  useEditStore.setState((state) => ({ params: { ...state.params, exposure: 1 } }));
  render(<Histogram renderer={{ readHistogramSample } as unknown as Renderer} />);
  await waitFor(() => expect(readHistogramSample.mock.lastCall?.[0]?.exposure).toBe(1));

  act(() => useUiStore.setState({ disabledSections: ['basic'] }));

  await waitFor(() => expect(readHistogramSample.mock.lastCall?.[0]?.exposure).toBe(0));
});
