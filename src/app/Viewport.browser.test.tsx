/**
 * Mounts the real Viewport in headless Chromium, where layout, ResizeObserver and
 * WebGL2 all exist, to check the wiring that unit tests cannot reach.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { Viewport } from '@/app/Viewport';
import { Renderer } from '@/engine/renderer';
import { INITIAL_VIEW, useViewStore } from '@/store/viewStore';

const HOST_WIDTH = 320;
const HOST_HEIGHT = 200;

function mountInSizedHost(onRendererChange = vi.fn()) {
  const host = document.createElement('div');
  host.style.cssText = `position: relative; width: ${HOST_WIDTH}px; height: ${HOST_HEIGHT}px;`;
  document.body.append(host);
  const result = render(<Viewport onRendererChange={onRendererChange} />, { container: host });
  const canvas = host.querySelector('canvas');
  if (!canvas) throw new Error('Viewport did not render a canvas');
  return { ...result, canvas, onRendererChange };
}

beforeEach(() => {
  useViewStore.setState({ viewport: { width: 0, height: 0 }, image: null, view: INITIAL_VIEW });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('Viewport', () => {
  test('sizes the drawing buffer to device pixels and reports it to the view store', async () => {
    const { canvas } = mountInSizedHost();
    const expected = {
      width: Math.round(HOST_WIDTH * devicePixelRatio),
      height: Math.round(HOST_HEIGHT * devicePixelRatio),
    };

    await vi.waitFor(() =>
      expect({ width: canvas.width, height: canvas.height }).toEqual(expected),
    );
    expect(useViewStore.getState().viewport).toEqual(expected);
  });

  test('hands the renderer to its owner on mount and withdraws it on unmount', async () => {
    const { unmount, onRendererChange } = mountInSizedHost();

    await vi.waitFor(() => expect(onRendererChange).toHaveBeenCalledWith(expect.any(Renderer)));
    unmount();

    expect(onRendererChange).toHaveBeenLastCalledWith(null);
  });

  test('shows an error instead of crashing when WebGL2 is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    mountInSizedHost();

    expect(screen.getByRole('alert').textContent).toMatch(/WebGL2 is not available/);
  });
});
