/**
 * The single slider used by every adjustment panel.
 *
 * A transparent native `<input type="range">` sits on top of a painted track,
 * so keyboard support, screen-reader semantics and touch targets come from the
 * platform while the visuals stay ours. Interaction rules live in `sliderMath`.
 */
import { useId, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, PointerEvent } from 'react';
import { useViewStore } from '@/store/viewStore';
import styles from '@/ui/Slider.module.css';
import {
  dragValue,
  keyboardValue,
  parseTypedValue,
  snapToStep,
  valueToFraction,
  type SliderRange,
} from '@/ui/sliderMath';

export interface SliderProps extends SliderRange {
  /** Human-readable name, shown next to the track and used as the a11y label. */
  label: string;
  value: number;
  /** Value restored by double-clicking the label or track. */
  defaultValue: number;
  /** Called for every intermediate value, including during a drag. */
  onChange: (value: number) => void;
  /**
   * Called once when an interaction ends (drag released, key pressed, value
   * typed). Undo history coalesces on this boundary; see M3.
   */
  onCommit?: (value: number) => void;
  /** Formats the numeric readout and `aria-valuetext`, e.g. `+0.50`. */
  format?: (value: number) => string;
  disabled?: boolean;
}

interface FineDragState {
  pointerId: number;
  startX: number;
  startValue: number;
  trackWidth: number;
}

/**
 * A labelled numeric slider.
 *
 * Interactions: drag to scrub, Shift+drag for 10× precision, arrows to step,
 * Shift+arrow for 10 steps, Home/End for the extremes, double-click to reset,
 * and click the readout to type an exact value.
 */
export function Slider({
  label,
  value,
  min,
  max,
  step,
  defaultValue,
  onChange,
  onCommit,
  format,
  disabled = false,
}: SliderProps) {
  const inputId = useId();
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const fineDrag = useRef<FineDragState | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const range: SliderRange = { min, max, step };
  const displayValue = format ? format(value) : String(value);
  const isModified = value !== defaultValue;

  /** Emits a change only when the value actually moved. */
  function emit(next: number): void {
    if (next !== value) onChange(next);
  }

  function reset(): void {
    if (disabled) return;
    emit(defaultValue);
    onCommit?.(defaultValue);
  }

  function handleNativeChange(event: ChangeEvent<HTMLInputElement>): void {
    emit(snapToStep(Number(event.target.value), range));
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const next = keyboardValue(event.key, event.shiftKey, value, range);
    if (next === null) return;
    // Take over from the browser so Shift+arrow and PageUp/Down stay consistent.
    event.preventDefault();
    emit(next);
    onCommit?.(next);
  }

  function handlePointerDown(event: PointerEvent<HTMLInputElement>): void {
    if (disabled) return;
    setIsDragging(true);
    useViewStore.getState().setDraggingSlider(true);
    if (!event.shiftKey) return; // Normal drags are handled natively.

    // Shift means precision: suppress the native jump-to-click and scrub manually.
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    fineDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startValue: value,
      trackWidth: trackAreaRef.current?.getBoundingClientRect().width ?? 0,
    };
  }

  function handlePointerMove(event: PointerEvent<HTMLInputElement>): void {
    const drag = fineDrag.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    emit(dragValue(drag.startValue, event.clientX - drag.startX, drag.trackWidth, range, true));
  }

  function handlePointerUp(event: PointerEvent<HTMLInputElement>): void {
    if (fineDrag.current?.pointerId === event.pointerId) {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      fineDrag.current = null;
    }
    if (isDragging) {
      setIsDragging(false);
      useViewStore.getState().setDraggingSlider(false);
      onCommit?.(value);
    }
  }

  function commitDraft(): void {
    if (draft === null) return;
    const parsed = parseTypedValue(draft, range);
    setDraft(null);
    // Unparseable input is discarded; the slider keeps its current value.
    if (parsed === null) return;
    emit(parsed);
    onCommit?.(parsed);
  }

  function handleDraftKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitDraft();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setDraft(null);
    }
  }

  return (
    <div
      className={styles.root}
      data-modified={isModified}
      data-dragging={isDragging}
      data-disabled={disabled}
      onContextMenu={(event) => {
        // Right-click resets to default, like double-click; typing keeps the native text menu.
        if (disabled || draft !== null) return;
        event.preventDefault();
        reset();
      }}
    >
      <label className={styles.label} htmlFor={inputId} onDoubleClick={reset}>
        {label}
      </label>

      <div className={styles.trackArea} ref={trackAreaRef} onDoubleClick={reset}>
        <input
          id={inputId}
          className={styles.input}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-valuetext={displayValue}
          onChange={handleNativeChange}
          onKeyDown={handleKeyDown}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />
        <div className={styles.track} aria-hidden="true">
          <div className={styles.fill} style={fillGeometry(value, defaultValue, range)} />
        </div>
        <div
          className={styles.thumb}
          aria-hidden="true"
          style={{ left: `${valueToFraction(value, range) * 100}%` }}
        />
      </div>

      {draft === null ? (
        <button
          type="button"
          className={styles.readout}
          onClick={() => setDraft(String(value))}
          disabled={disabled}
          aria-label={`Edit ${label} value`}
        >
          {displayValue}
        </button>
      ) : (
        <input
          type="text"
          inputMode="decimal"
          className={styles.readoutInput}
          value={draft}
          autoFocus
          aria-label={`${label} value`}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleDraftKeyDown}
          onBlur={commitDraft}
        />
      )}
    </div>
  );
}

/**
 * The filled part of the track runs from the default value to the current one,
 * so a slider that is centred at zero fills outward in either direction.
 */
function fillGeometry(
  value: number,
  defaultValue: number,
  range: SliderRange,
): { left: string; width: string } {
  const from = valueToFraction(defaultValue, range);
  const to = valueToFraction(value, range);
  return {
    left: `${Math.min(from, to) * 100}%`,
    width: `${Math.abs(to - from) * 100}%`,
  };
}
