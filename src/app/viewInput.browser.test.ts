/**
 * Input mapping tests with real DOM events and layout (Vitest browser project).
 * The canvas is 100×50 CSS px with a 200×100 drawing buffer, i.e. a 2× display,
 * so every expectation also checks the CSS → device pixel conversion.
 */
import { afterEach, describe, expect, test, vi } from 'vitest';
import { attachViewInput, type ViewInputActions } from '@/app/viewInput';

let cleanup: (() => void) | null = null;

afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.innerHTML = '';
});

function setup() {
  const canvas = document.createElement('canvas');
  canvas.width = 200;
  canvas.height = 100;
  Object.assign(canvas.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: '100px',
    height: '50px',
  });
  document.body.append(canvas);
  const actions = {
    zoomAt: vi.fn(),
    panBy: vi.fn(),
    pinch: vi.fn(),
    toggleFitOneToOne: vi.fn(),
    fit: vi.fn(),
    onDragChange: vi.fn(),
  } satisfies ViewInputActions;
  const detach = attachViewInput(canvas, actions);
  cleanup = detach;
  return { canvas, actions, detach };
}

const pointer = (type: string, id: number, x: number, y: number, pointerType = 'touch') =>
  new PointerEvent(type, {
    pointerId: id,
    clientX: x,
    clientY: y,
    button: 0,
    pointerType,
    bubbles: true,
  });

describe('attachViewInput', () => {
  test('painting with a tool does not move the photo, but two fingers still zoom it', () => {
    const { canvas, actions } = setup();
    (actions as ViewInputActions).isToolActive = () => true;

    canvas.dispatchEvent(pointer('pointerdown', 1, 10, 10));
    canvas.dispatchEvent(pointer('pointermove', 1, 25, 5));
    canvas.dispatchEvent(new MouseEvent('dblclick'));
    expect(actions.panBy).not.toHaveBeenCalled();
    expect(actions.fit).not.toHaveBeenCalled();

    canvas.dispatchEvent(pointer('pointerdown', 2, 60, 10));
    canvas.dispatchEvent(pointer('pointermove', 2, 80, 10));
    expect(actions.pinch).toHaveBeenCalled();
  });

  test('dragging pans by the movement in device pixels', () => {
    const { canvas, actions } = setup();

    canvas.dispatchEvent(pointer('pointerdown', 1, 10, 10, 'mouse'));
    canvas.dispatchEvent(pointer('pointermove', 1, 25, 5, 'mouse'));
    canvas.dispatchEvent(pointer('pointerup', 1, 25, 5, 'mouse'));

    expect(actions.panBy).toHaveBeenCalledWith({ x: 30, y: -10 });
    expect(actions.onDragChange.mock.calls).toEqual([[true], [false]]);
  });

  test('ignores right-button drags', () => {
    const { canvas, actions } = setup();

    canvas.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 1, button: 2, pointerType: 'mouse' }),
    );
    canvas.dispatchEvent(pointer('pointermove', 1, 50, 50, 'mouse'));

    expect(actions.panBy).not.toHaveBeenCalled();
  });

  test('moving without pressing does not pan', () => {
    const { canvas, actions } = setup();
    canvas.dispatchEvent(pointer('pointermove', 1, 50, 20, 'mouse'));
    expect(actions.panBy).not.toHaveBeenCalled();
  });

  test('two fingers spreading apart pinch-zoom about their midpoint', () => {
    const { canvas, actions } = setup();

    canvas.dispatchEvent(pointer('pointerdown', 1, 40, 25));
    canvas.dispatchEvent(pointer('pointerdown', 2, 60, 25));
    canvas.dispatchEvent(pointer('pointermove', 2, 80, 25));

    expect(actions.pinch).toHaveBeenCalledOnce();
    const step = actions.pinch.mock.calls[0]?.[0];
    expect(step.factor).toBeCloseTo(2);
    expect(step.anchor).toEqual({ x: 120, y: 50 });
    expect(actions.panBy).not.toHaveBeenCalled();
  });

  test('a pinch (ctrl+wheel) zooms about the cursor and stops the page scrolling', () => {
    const { canvas, actions } = setup();
    const wheel = new WheelEvent('wheel', {
      deltaY: -100,
      clientX: 30,
      clientY: 20,
      ctrlKey: true,
      cancelable: true,
    });

    canvas.dispatchEvent(wheel);

    expect(wheel.defaultPrevented).toBe(true);
    const [factor, anchor] = actions.zoomAt.mock.calls[0] ?? [];
    expect(factor).toBeGreaterThan(1);
    expect(anchor).toEqual({ x: 60, y: 40 });
  });

  test('a plain wheel does not zoom', () => {
    const { canvas, actions } = setup();
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
    expect(actions.zoomAt).not.toHaveBeenCalled();
  });

  test('ctrl+= and ctrl+- zoom in and out', () => {
    const { actions } = setup();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '=', ctrlKey: true, cancelable: true }),
    );
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: '-', ctrlKey: true, cancelable: true }),
    );
    expect(actions.zoomAt.mock.calls[0]?.[0]).toBeGreaterThan(1);
    expect(actions.zoomAt.mock.calls[1]?.[0]).toBeLessThan(1);
  });

  test('Z toggles fit/100% about the last hovered point', () => {
    const { canvas, actions } = setup();
    canvas.dispatchEvent(pointer('pointermove', 1, 50, 25, 'mouse'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }));

    expect(actions.toggleFitOneToOne).toHaveBeenCalledWith({ x: 100, y: 50 });
  });

  test('Z toggles about the centre once the pointer has left the canvas', () => {
    const { canvas, actions } = setup();
    canvas.dispatchEvent(pointer('pointermove', 1, 50, 25, 'mouse'));
    canvas.dispatchEvent(new PointerEvent('pointerleave'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z' }));

    expect(actions.toggleFitOneToOne).toHaveBeenCalledWith(undefined);
  });

  test('Ctrl+Z and Cmd+Z are left alone for undo', () => {
    const { actions } = setup();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true }));
    expect(actions.toggleFitOneToOne).not.toHaveBeenCalled();
  });

  test('typing Z into a text field does not change the zoom', () => {
    const { actions } = setup();
    const field = document.createElement('input');
    document.body.append(field);

    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', bubbles: true }));

    expect(actions.toggleFitOneToOne).not.toHaveBeenCalled();
  });

  test('detaching removes every listener', () => {
    const { canvas, actions, detach } = setup();
    detach();
    cleanup = null;

    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z' }));
    canvas.dispatchEvent(pointer('pointerdown', 1, 1, 1, 'mouse'));

    expect(actions.zoomAt).not.toHaveBeenCalled();
    expect(actions.toggleFitOneToOne).not.toHaveBeenCalled();
    expect(actions.onDragChange).not.toHaveBeenCalled();
  });
});
