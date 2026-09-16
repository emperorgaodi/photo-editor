/**
 * Draggable divider that sets the right panel's width.
 *
 * Exposed as an ARIA separator with a value, so it can be resized with the
 * keyboard as well as the pointer.
 */
import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import styles from '@/app/AppShell.module.css';
import { RIGHT_PANEL_MAX_WIDTH, RIGHT_PANEL_MIN_WIDTH, useUiStore } from '@/store/uiStore';

/** Pixels moved per arrow key press. */
const KEYBOARD_STEP_PX = 16;

interface DragState {
  pointerId: number;
  startX: number;
  startWidth: number;
}

export function ResizeHandle() {
  const width = useUiStore((state) => state.rightPanelWidth);
  const setWidth = useUiStore((state) => state.setRightPanelWidth);
  const drag = useRef<DragState | null>(null);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width };
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    // The panel is on the right, so dragging left makes it wider.
    setWidth(state.startWidth - (event.clientX - state.startX));
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    drag.current = null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        setWidth(width + KEYBOARD_STEP_PX);
        break;
      case 'ArrowRight':
        event.preventDefault();
        setWidth(width - KEYBOARD_STEP_PX);
        break;
      case 'Home':
        event.preventDefault();
        setWidth(RIGHT_PANEL_MAX_WIDTH);
        break;
      case 'End':
        event.preventDefault();
        setWidth(RIGHT_PANEL_MIN_WIDTH);
        break;
      default:
        break;
    }
  }

  return (
    <div
      className={styles.resizeHandle}
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={Math.round(width)}
      aria-valuemin={RIGHT_PANEL_MIN_WIDTH}
      aria-valuemax={RIGHT_PANEL_MAX_WIDTH}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    />
  );
}
