/**
 * The live RGB histogram panel.
 *
 * The GPU downsamples the current frame (`Renderer.readHistogramSample`), this
 * bins it (`computeHistogram`) and paints the three channels with additive
 * blending on a 2D canvas. It resamples when the displayed photo changes.
 *
 * Resampling is driven by React deps: the loaded photo and the edit params. Each
 * change schedules one rAF and cancels the previous, so a slider drag samples at
 * most once per frame — cheap for a ≤256px readback, no explicit throttle needed.
 */
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { EDIT_RANGES } from '@/edits/ranges';
import { withoutSections } from '@/edits/sections';
import styles from '@/ui/Histogram.module.css';
import { useHistStore } from '@/store/histStore';
import {
  computeHistogram,
  HISTOGRAM_BINS,
  peakCount,
  type HistogramBins,
  histogramRegion,
  type HistogramRegion,
} from '@/ui/histogramMath';
import type { Renderer } from '@/engine/renderer';
import { useMetadataStore } from '@/store/metadataStore';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';
import { usePhotoStore } from '@/store/photoStore';
import { useUiStore } from '@/store/uiStore';
import { useViewStore } from '@/store/viewStore';

/** Drawing resolution: one column per bin; CSS stretches it to the panel width. */
const CANVAS_WIDTH = HISTOGRAM_BINS;
const CANVAS_HEIGHT = 120;

/** Additive channel fills; overlaps brighten toward white where channels agree. */
const CHANNELS: readonly { key: keyof HistogramBins; style: string }[] = [
  { key: 'r', style: 'rgba(255, 70, 70, 0.72)' },
  { key: 'g', style: 'rgba(70, 220, 90, 0.72)' },
  { key: 'b', style: 'rgba(90, 130, 255, 0.72)' },
];

function drawHistogram(canvas: HTMLCanvasElement, bins: HistogramBins): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const peak = peakCount(bins);
  if (peak === 0) return;

  context.globalCompositeOperation = 'lighter';
  for (const { key, style } of CHANNELS) {
    const counts = bins[key];
    context.fillStyle = style;
    for (let x = 0; x < HISTOGRAM_BINS; x++) {
      const height = ((counts[x] as number) / peak) * CANVAS_HEIGHT;
      if (height > 0) context.fillRect(x, CANVAS_HEIGHT - height, 1, height);
    }
  }
  context.globalCompositeOperation = 'source-over';
}

export interface HistogramProps {
  /** The renderer whose current frame is sampled, or `null` before it is ready. */
  renderer: Renderer | null;
}

/** Share of pixels that must sit at 0/255 before the clip arrow lights (ignores stray pixels). */
const CLIP_FRACTION = 0.0005;

function hasClipping(bins: HistogramBins, edge: 0 | 255): boolean {
  const total = bins.r.reduce((sum, n) => sum + n, 0);
  const limit = total * CLIP_FRACTION;
  return (
    (bins.r[edge] as number) > limit ||
    (bins.g[edge] as number) > limit ||
    (bins.b[edge] as number) > limit
  );
}

export function Histogram({ renderer }: HistogramProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [clipLeft, setClipLeft] = useState(false);
  const [clipRight, setClipRight] = useState(false);
  // `image` identity changes each time a photo loads; `fileName` covers reopening.
  const image = useViewStore((state) => state.image);
  const fileName = usePhotoStore((state) => state.fileName);
  // A new `params`/`geometry`/`curve` object on every edit re-runs the effect, so bins track edits.
  const params = useEditStore((state) => state.params);
  const geometry = useEditStore((state) => state.geometry);
  const curve = useEditStore((state) => state.curve);
  const lut = useLutStore((state) => state.cube);
  const locals = useEditStore((state) => state.locals);
  const retouch = useEditStore((state) => state.retouch);
  const redEye = useEditStore((state) => state.redEye);
  const disabledSections = useUiStore((state) => state.disabledSections);
  const metadata = useMetadataStore((state) => state.metadata);
  const [hover, setHover] = useState<ReturnType<typeof histogramRegion> | null>(null);
  const drag = useRef<{
    key: HistogramRegion;
    label: string;
    startX: number;
    startValue: number;
  } | null>(null);

  const regionAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return histogramRegion(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
  };
  function handlePointerDown(event: PointerEvent<HTMLDivElement>): void {
    if (!image) return;
    const region = regionAt(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      key: region.key,
      label: region.label,
      startX: event.clientX,
      startValue: useEditStore.getState().params[region.key],
    };
    setHover(region);
  }
  function handlePointerMove(event: PointerEvent<HTMLDivElement>): void {
    const active = drag.current;
    if (!active) {
      if (image) setHover(regionAt(event));
      return;
    }
    const range = EDIT_RANGES[active.key];
    // Dragging full width sweeps 1/4 of the slider range for precise control.
    // No step-snapping during drag — raw float for smooth feel; snap happens on commit.
    const delta =
      ((event.clientX - active.startX) / event.currentTarget.clientWidth) *
      ((range.max - range.min) / 4);
    useEditStore
      .getState()
      .setParam(active.key, Math.min(range.max, Math.max(range.min, active.startValue + delta)));
  }
  function handlePointerUp(): void {
    const active = drag.current;
    if (!active) return;
    drag.current = null;
    // Snap to step on release so the stored value is clean.
    const range = EDIT_RANGES[active.key];
    const raw = useEditStore.getState().params[active.key];
    const snapped = Math.round(raw / range.step) * range.step;
    useEditStore.getState().setParam(active.key, Math.min(range.max, Math.max(range.min, snapped)));
    useEditStore.getState().commit(`${active.label} (histogram)`, active.key);
  }

  const settings = metadata
    ? [metadata.iso, metadata.focalLength, metadata.aperture, metadata.shutter].filter(
        (v): v is string => v !== null,
      )
    : [];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!renderer || !image) {
      canvas.getContext('2d')?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      setClipLeft(false);
      setClipRight(false);
      useHistStore.getState().setBins(null);
      return;
    }

    // Defer one frame so a just-uploaded photo is on the GPU before we read it.
    const frame = requestAnimationFrame(() => {
      const shown = withoutSections({ params, curve, locals, redEye }, disabledSections);
      const sample = renderer.readHistogramSample(
        shown.params,
        geometry,
        shown.curve,
        lut,
        shown.locals,
        retouch,
        shown.redEye,
      );
      if (sample) {
        const bins = computeHistogram(sample);
        drawHistogram(canvas, bins);
        setClipLeft(hasClipping(bins, 0));
        setClipRight(hasClipping(bins, 255));
        useHistStore.getState().setBins(bins);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [
    renderer,
    image,
    fileName,
    params,
    geometry,
    curve,
    lut,
    locals,
    retouch,
    redEye,
    disabledSections,
  ]);

  return (
    <section className={styles.root} aria-labelledby="histogram-heading">
      <h2 id="histogram-heading" className={styles.heading}>
        Histogram
      </h2>
      <div
        className={styles.canvasWrap}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          if (!drag.current) setHover(null);
        }}
      >
        {hover && image && (
          <span
            className={styles.region}
            style={{ left: `${hover.start * 100}%`, width: `${(hover.end - hover.start) * 100}%` }}
          >
            <span className={styles.regionLabel}>{hover.label}</span>
          </span>
        )}
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          role="img"
          aria-label="RGB histogram of the current photo"
        />
        <span
          className={`${styles.clipArrow} ${styles.clipArrowLeft} ${clipLeft ? styles.clipArrowLeftOn : ''}`}
          title={clipLeft ? 'Blacks are clipped' : 'No black clipping'}
          role="img"
          aria-label={clipLeft ? 'Shadow clipping' : 'No shadow clipping'}
        />
        <span
          className={`${styles.clipArrow} ${styles.clipArrowRight} ${clipRight ? styles.clipArrowRightOn : ''}`}
          title={clipRight ? 'Whites are clipped' : 'No white clipping'}
          role="img"
          aria-label={clipRight ? 'Highlight clipping' : 'No highlight clipping'}
        />
      </div>
      {settings.length > 0 && (
        <p className={styles.cameraLine}>
          {settings.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </p>
      )}
    </section>
  );
}
