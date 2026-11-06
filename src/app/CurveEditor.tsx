/**
 * The master tone-curve editor (M4): an SVG plot whose control points map input
 * (x) to output (y), both 0..1. Drag a point to move it, click empty space to
 * add one, double-click a point to delete it. Endpoints keep their x (0 and 1).
 *
 * A channel selector switches between the master (RGB) curve and the per-channel
 * R/G/B curves; each is edited and stored independently. Draft UI awaiting the
 * owner's design/copy sign-off.
 */
import { useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import styles from '@/app/CurveEditor.module.css';
import {
  CURVE_CHANNELS,
  defaultCurve,
  evaluateCurve,
  isIdentityCurve,
  type CurveChannel,
  type CurvePoint,
} from '@/edits/curve';
import { useEditStore } from '@/store/editStore';
import { useHistStore } from '@/store/histStore';
import { HISTOGRAM_BINS } from '@/ui/histogramMath';

/** Display label for each curve channel. */
const CHANNEL_LABELS: Record<CurveChannel, string> = {
  master: 'RGB',
  red: 'Red',
  green: 'Green',
  blue: 'Blue',
};

/** Plot size in SVG units (the CSS scales it to the panel width). */
const SIZE = 220;
/** How many segments to sample the curve into for the drawn path. */
const CURVE_SAMPLES = 48;
/** Minimum x-gap enforced between a dragged interior point and its neighbours. */
const MIN_X_GAP = 0.02;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** Curve coords (0..1, y up) → SVG coords (y down). */
function toSvg(point: CurvePoint): { cx: number; cy: number } {
  return { cx: point.x * SIZE, cy: (1 - point.y) * SIZE };
}

function curvePath(points: CurvePoint[]): string {
  const steps: string[] = [];
  for (let i = 0; i <= CURVE_SAMPLES; i++) {
    const x = i / CURVE_SAMPLES;
    const y = evaluateCurve(points, x);
    steps.push(`${i === 0 ? 'M' : 'L'} ${(x * SIZE).toFixed(2)} ${((1 - y) * SIZE).toFixed(2)}`);
  }
  return steps.join(' ');
}

/** Default region boundary positions (0..1) separating Shadows/Darks/Lights/Highlights. */
const DEFAULT_REGIONS: [number, number, number] = [0.25, 0.5, 0.75];

export function CurveEditor() {
  const curves = useEditStore((state) => state.curve);
  const setCurve = useEditStore((state) => state.setCurve);
  const commit = useEditStore((state) => state.commit);
  const svgRef = useRef<SVGSVGElement>(null);
  const regionBarRef = useRef<HTMLDivElement>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [channel, setChannel] = useState<CurveChannel>('master');
  const [regions, setRegions] = useState<[number, number, number]>(DEFAULT_REGIONS);
  const [regionDrag, setRegionDrag] = useState<number | null>(null);
  const curve = curves[channel];
  const bins = useHistStore((s) => s.bins);

  function handleRegionPointerDown(event: ReactPointerEvent, index: number): void {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setRegionDrag(index);
  }

  function handleRegionPointerMove(event: ReactPointerEvent): void {
    if (regionDrag === null) return;
    const bar = regionBarRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const x = clamp01((event.clientX - rect.left) / rect.width);
    setRegions((prev) => {
      const next: [number, number, number] = [...prev];
      const lo = regionDrag === 0 ? 0.05 : (prev[regionDrag - 1] as number) + 0.05;
      const hi = regionDrag === 2 ? 0.95 : (prev[regionDrag + 1] as number) - 0.05;
      next[regionDrag] = Math.min(hi, Math.max(lo, x));
      return next;
    });
  }

  const isEndpoint = (index: number): boolean => index === 0 || index === curve.length - 1;

  /** Pointer position as curve coords (0..1, y up), clamped to the plot. */
  function pointerCoords(event: ReactPointerEvent): CurvePoint {
    const rect = svgRef.current!.getBoundingClientRect();
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01(1 - (event.clientY - rect.top) / rect.height),
    };
  }

  function movePoint(index: number, to: CurvePoint): void {
    const next = curve.map((point) => ({ ...point }));
    if (index === 0) {
      next[0] = { x: 0, y: to.y };
    } else if (index === curve.length - 1) {
      next[index] = { x: 1, y: to.y };
    } else {
      const lo = next[index - 1]!.x + MIN_X_GAP;
      const hi = next[index + 1]!.x - MIN_X_GAP;
      next[index] = { x: Math.min(hi, Math.max(lo, to.x)), y: to.y };
    }
    setCurve(channel, next);
  }

  function handlePointDown(event: ReactPointerEvent, index: number): void {
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragIndex(index);
  }

  function handleBackgroundDown(event: ReactPointerEvent): void {
    // Click empty space: insert a point there and start dragging it.
    const at = pointerCoords(event);
    const next = [...curve.map((point) => ({ ...point })), at].sort((a, b) => a.x - b.x);
    setCurve(channel, next);
    svgRef.current?.setPointerCapture?.(event.pointerId);
    setDragIndex(next.indexOf(at));
  }

  function handleMove(event: ReactPointerEvent): void {
    if (dragIndex === null) return;
    movePoint(dragIndex, pointerCoords(event));
  }

  function handleUp(): void {
    if (dragIndex === null) return;
    setDragIndex(null);
    commit('Tone curve');
  }

  function handlePointDoubleClick(event: ReactMouseEvent, index: number): void {
    event.stopPropagation();
    if (isEndpoint(index)) return;
    setCurve(
      channel,
      curve.filter((_, i) => i !== index),
    );
    commit('Tone curve');
  }

  function handleReset(): void {
    setCurve(channel, defaultCurve());
    commit('Tone curve');
  }

  return (
    <section className={styles.panel} aria-labelledby="curve-heading">
      <div className={styles.headerRow}>
        <h2 id="curve-heading" className={styles.heading}>
          Tone curve
        </h2>
        <button
          type="button"
          className={styles.reset}
          onClick={handleReset}
          disabled={isIdentityCurve(curve)}
        >
          Reset
        </button>
      </div>

      <div className={styles.channels} role="group" aria-label="Curve channel">
        {CURVE_CHANNELS.map((option) => (
          <button
            key={option}
            type="button"
            className={styles.channel}
            aria-pressed={option === channel}
            onClick={() => setChannel(option)}
          >
            {CHANNEL_LABELS[option]}
          </button>
        ))}
      </div>

      <svg
        ref={svgRef}
        className={styles.plot}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label="Tone curve editor"
        onPointerDown={handleBackgroundDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
      >
        {bins &&
          channel !== 'master' &&
          (() => {
            const data = bins[channel === 'red' ? 'r' : channel === 'green' ? 'g' : 'b'];
            const peak = Math.max(...Array.from(data));
            if (peak === 0) return null;
            const barW = SIZE / HISTOGRAM_BINS;
            const fill =
              channel === 'red'
                ? 'rgba(255,80,80,0.22)'
                : channel === 'green'
                  ? 'rgba(80,200,80,0.22)'
                  : 'rgba(80,120,255,0.22)';
            return (
              <g aria-hidden="true">
                {Array.from(data).map((count, i) => {
                  const h = (count / peak) * SIZE;
                  return (
                    <rect
                      key={i}
                      x={i * barW}
                      y={SIZE - h}
                      width={barW + 0.5}
                      height={h}
                      fill={fill}
                    />
                  );
                })}
              </g>
            );
          })()}
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t}>
            <line className={styles.grid} x1={t * SIZE} y1={0} x2={t * SIZE} y2={SIZE} />
            <line className={styles.grid} x1={0} y1={t * SIZE} x2={SIZE} y2={t * SIZE} />
          </g>
        ))}
        <line className={styles.diagonal} x1={0} y1={SIZE} x2={SIZE} y2={0} />
        <path className={styles.curve} d={curvePath(curve)} />
        {curve.map((point, index) => {
          const { cx, cy } = toSvg(point);
          return (
            <circle
              key={index}
              className={styles.point}
              cx={cx}
              cy={cy}
              r={6}
              onPointerDown={(event) => handlePointDown(event, index)}
              onDoubleClick={(event) => handlePointDoubleClick(event, index)}
            />
          );
        })}
      </svg>

      <div
        ref={regionBarRef}
        className={styles.regionBar}
        onPointerMove={handleRegionPointerMove}
        onPointerUp={() => setRegionDrag(null)}
        onPointerCancel={() => setRegionDrag(null)}
        aria-label="Tone region boundaries"
      >
        {(['Shadows', 'Darks', 'Lights', 'Highlights'] as const).map((label, i) => {
          const left = i === 0 ? 0 : (regions[i - 1] as number);
          const right = i === 3 ? 1 : (regions[i] as number);
          return (
            <span
              key={label}
              className={styles.regionLabel}
              style={{ left: `${left * 100}%`, width: `${(right - left) * 100}%` }}
            >
              {label}
            </span>
          );
        })}
        {regions.map((pos, index) => (
          <button
            key={index}
            type="button"
            className={styles.regionHandle}
            style={{ left: `${pos * 100}%` }}
            onPointerDown={(e) => handleRegionPointerDown(e, index)}
            aria-label={`Region boundary ${index + 1}`}
          />
        ))}
      </div>

      <p className={styles.hint}>Click to add a point · double-click to remove</p>
    </section>
  );
}
