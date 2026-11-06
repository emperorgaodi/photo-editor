import { useRef } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import styles from '@/app/AppShell.module.css';
import {
  LEFT_PANEL_MAX_WIDTH,
  LEFT_PANEL_MIN_WIDTH,
  RIGHT_PANEL_MAX_WIDTH,
  RIGHT_PANEL_MIN_WIDTH,
  useUiStore,
} from '@/store/uiStore';

const KEYBOARD_STEP_PX = 16;

interface DragState {
  pointerId: number;
  startX: number;
  startWidth: number;
}

type Side = 'left' | 'right';

interface ResizeHandleProps {
  side?: Side;
}

export function ResizeHandle({ side = 'right' }: ResizeHandleProps) {
  const width = useUiStore((s) => (side === 'left' ? s.leftPanelWidth : s.rightPanelWidth));
  const setWidth = useUiStore((s) =>
    side === 'left' ? s.setLeftPanelWidth : s.setRightPanelWidth,
  );
  const togglePanel = useUiStore((s) => (side === 'left' ? s.toggleLeftPanel : s.toggleRightPanel));
  const isOpen = useUiStore((s) => (side === 'left' ? s.isLeftPanelOpen : s.isRightPanelOpen));
  const drag = useRef<DragState | null>(null);

  const min = side === 'left' ? LEFT_PANEL_MIN_WIDTH : RIGHT_PANEL_MIN_WIDTH;
  const max = side === 'left' ? LEFT_PANEL_MAX_WIDTH : RIGHT_PANEL_MAX_WIDTH;
  const closeThreshold = min * 0.6;

  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (!isOpen) {
      togglePanel();
      drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: min };
    } else {
      drag.current = { pointerId: event.pointerId, startX: event.clientX, startWidth: width };
    }
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    const dx = event.clientX - state.startX;
    const newWidth = side === 'left' ? state.startWidth + dx : state.startWidth - dx;
    if (newWidth < closeThreshold) {
      if (isOpen) togglePanel();
      return;
    }
    if (!isOpen) togglePanel();
    setWidth(newWidth);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>): void {
    if (drag.current?.pointerId !== event.pointerId) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    drag.current = null;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const growKey = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
    const shrinkKey = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
    switch (event.key) {
      case growKey:
        event.preventDefault();
        setWidth(width + KEYBOARD_STEP_PX);
        break;
      case shrinkKey:
        event.preventDefault();
        setWidth(width - KEYBOARD_STEP_PX);
        break;
      case 'Home':
        event.preventDefault();
        setWidth(max);
        break;
      case 'End':
        event.preventDefault();
        setWidth(min);
        break;
      default:
        break;
    }
  }

  const className = isOpen
    ? side === 'left'
      ? styles.resizeHandleLeft
      : styles.resizeHandle
    : side === 'left'
      ? styles.edgeHandleLeft
      : styles.edgeHandleRight;

  return (
    <div
      className={className}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${side} panel`}
      aria-valuenow={isOpen ? Math.round(width) : 0}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    />
  );
}
