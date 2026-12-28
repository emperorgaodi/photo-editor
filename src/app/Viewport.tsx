/**
 * The editor canvas. Owns the GPU renderer, keeps the drawing buffer at device
 * resolution, and wires input to the view store.
 *
 * Drawing is driven by a store subscription outside React (ARCHITECTURE §8):
 * zooming and panning never re-render this component.
 */
import { useEffect, useRef, useState } from 'react';
import styles from '@/app/Viewport.module.css';
import { attachViewInput } from '@/app/viewInput';
import { useContextMenu, type ContextMenuItem } from '@/app/ContextMenu';
import { pasteSettingsToSelection } from '@/app/editPersistence';
import { sampleSourceUv } from '@/edits/geometry';
import { maskOf } from '@/edits/mask';
import { defaultSourceFor } from '@/edits/retouch';
import { EDIT_GROUPS, createDefaultEdits } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';
import { neutralizingWhiteBalance } from '@/edits/whiteBalance';
import { Renderer, type Rgb } from '@/engine/renderer';
import { imagePointAt, type Size } from '@/engine/view';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useToolStore } from '@/store/toolStore';
import { useUiStore } from '@/store/uiStore';
import { useViewStore } from '@/store/viewStore';

const SECTION_TO_GROUPS: Record<string, string[]> = {
  basic: ['whiteBalance', 'tone', 'presence'],
  hsl: ['hslHue', 'hslSat', 'hslLum'],
  grading: ['gradeShadows', 'gradeMidtones', 'gradeHighlights'],
  detail: ['detail'],
  lens: ['lensCorrections'],
  perspective: ['perspective'],
  effects: ['effects', 'grain'],
  calibration: ['calibration'],
};

const _defaults = createDefaultEdits(false);

function applyDisabledSections(params: EditParams, disabled: string[]): EditParams {
  let out = params;
  for (const [section, groupIds] of Object.entries(SECTION_TO_GROUPS)) {
    if (!disabled.includes(section)) continue;
    for (const gid of groupIds) {
      const group = EDIT_GROUPS.find((g) => g.id === gid);
      if (!group) continue;
      for (const f of group.fields) {
        if (out[f.key] !== _defaults[f.key]) out = { ...out, [f.key]: _defaults[f.key] };
      }
    }
  }
  return out;
}

export interface ViewportProps {
  /**
   * Receives the renderer once the GPU context is ready — again after the context
   * is restored (the photo must then be set again) — and `null` on unmount.
   */
  onRendererChange?: (renderer: Renderer | null) => void;
  /** Content-aware fill: a click maps to a normalised image point (0..1) to fill. */
  onFillAt?: (nx: number, ny: number) => void;
}

/** Used if the `--c-viewer` theme token is missing or not a `#rrggbb` colour. */
const FALLBACK_BACKGROUND: Rgb = [0, 0, 0];
const THEME_FADE_MS = 400;
const HEX_COLOR = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** Reads the canvas background from the theme so the GPU and CSS always agree. */
function readThemeBackground(element: Element): Rgb {
  const match = HEX_COLOR.exec(getComputedStyle(element).getPropertyValue('--c-viewer').trim());
  if (!match) return FALLBACK_BACKGROUND;
  const channel = (hex: string | undefined) => parseInt(hex ?? '0', 16) / 255;
  return [channel(match[1]), channel(match[2]), channel(match[3])];
}

/** Exact device-pixel size where supported; otherwise CSS size × devicePixelRatio. */
function devicePixelSize(entry: ResizeObserverEntry): Size {
  const box = entry.devicePixelContentBoxSize?.[0];
  if (box) return { width: box.inlineSize, height: box.blockSize };
  const ratio = window.devicePixelRatio || 1;
  return {
    width: Math.round(entry.contentRect.width * ratio),
    height: Math.round(entry.contentRect.height * ratio),
  };
}

function observeDevicePixels(observer: ResizeObserver, element: Element): void {
  try {
    observer.observe(element, { box: 'device-pixel-content-box' });
  } catch {
    // Safari does not support device-pixel-content-box; fall back to CSS pixels.
    observer.observe(element);
  }
}

export function Viewport({ onRendererChange, onFillAt }: ViewportProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const onRendererChangeRef = useRef(onRendererChange);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const hasImage = useViewStore((state) => state.image !== null);
  const isShowingBefore = useViewStore((state) => state.isShowingBefore);
  const isSplitting = useViewStore((state) => state.isSplitting);
  const splitX = useViewStore((state) => state.splitX);
  const isPickingWhiteBalance = useToolStore((state) => state.isPickingWhiteBalance);
  const isPickingMaskColor = useToolStore((state) => state.isPickingMaskColor);
  const isBrushingMask = useToolStore((state) => state.isBrushingMask);
  const isRetouching = useToolStore((state) => state.isRetouching);
  const isRedEyeing = useToolStore((state) => state.isRedEyeing);
  const isFilling = useToolStore((state) => state.isFilling);
  const isRemoving = useToolStore((state) => state.isRemoving);
  const isTAT = useToolStore((state) => state.isTAT);

  useEffect(() => {
    onRendererChangeRef.current = onRendererChange;
  }, [onRendererChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let frame = 0;
    let background = readThemeBackground(canvas);
    let renderer: Renderer;
    try {
      renderer = new Renderer(canvas, {
        onContextLost: () => setError('The graphics context was lost. Trying to restore it…'),
        onContextRestored: () => {
          setError(null);
          onRendererChangeRef.current?.(renderer);
          scheduleDraw();
        },
        onRestoreFailed: () =>
          setError('The graphics context could not be restored. Reload the editor.'),
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The GPU renderer could not start.');
      return;
    }
    rendererRef.current = renderer;

    const draw = () => {
      const state = useViewStore.getState();
      const editState = useEditStore.getState();
      const before = state.isShowingBefore;
      const disabled = useUiStore.getState().disabledSections;
      let params = editState.params;
      let curve: typeof editState.curve | undefined = editState.curve;
      if (!before && disabled.length > 0) {
        params = applyDisabledSections(params, disabled);
        if (disabled.includes('toneCurve')) curve = undefined;
      }
      renderer.render(state.view, background, {
        showClipping: state.isClippingShown,
        gamutWarn: useUiStore.getState().softProofing,
        edits: before ? undefined : params,
        curve: before ? undefined : curve,
        lut: before ? undefined : useLutStore.getState().cube,
        locals: before ? [] : editState.locals,
        retouch: before ? [] : editState.retouch,
        redEye: before ? [] : editState.redEye,
        geometry: editState.geometry,
        split: state.isSplitting ? state.splitX : undefined,
        // Render the half-res proxy while a slider is being dragged so scrubbing
        // stays smooth on large images; the pointer-up redraw lands at full res.
        quality: state.isDraggingSlider ? 'proxy' : 'full',
      });
    };
    function scheduleDraw(): void {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    }

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const size = devicePixelSize(entry);
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
      }
      useViewStore.getState().setViewportSize(size);
      // Resizing clears the canvas; draw before this frame paints to avoid a flash.
      draw();
    });
    observeDevicePixels(resizeObserver, canvas);

    // View changes (zoom/pan) and edit changes both trigger a coalesced redraw.
    const unsubscribeView = useViewStore.subscribe(scheduleDraw);
    const unsubscribeEdit = useEditStore.subscribe(scheduleDraw);
    const unsubscribeLut = useLutStore.subscribe(scheduleDraw);
    // A loaded or replaced analysis map changes what image-driven masks cover.
    const unsubscribeAnalysis = useAnalysisStore.subscribe(scheduleDraw);
    let fadeFrame = 0;
    const unsubscribeUi = useUiStore.subscribe((next, prev) => {
      if (next.theme === prev.theme) return scheduleDraw();
      cancelAnimationFrame(fadeFrame);
      // Wait a frame so the new data-theme is committed before reading the token.
      fadeFrame = requestAnimationFrame((start) => {
        const from = background;
        const to = readThemeBackground(canvas);
        const step = (now: number) => {
          const k = Math.min(1, (now - start) / THEME_FADE_MS);
          background = [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * k) as unknown as Rgb;
          draw();
          if (k < 1) fadeFrame = requestAnimationFrame(step);
        };
        step(start);
      });
    });
    const store = useViewStore.getState();
    const detachInput = attachViewInput(canvas, {
      zoomAt: store.zoomAt,
      panBy: store.panBy,
      pinch: store.pinch,
      toggleFitOneToOne: store.toggleFitOneToOne,
      fit: store.fit,
      onDragChange: setIsDragging,
      isToolActive: () => canvas.dataset.picking === 'true',
    });
    onRendererChangeRef.current?.(renderer);
    scheduleDraw();

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(fadeFrame);
      unsubscribeView();
      unsubscribeEdit();
      unsubscribeLut();
      unsubscribeAnalysis();
      unsubscribeUi();
      detachInput();
      resizeObserver.disconnect();
      onRendererChangeRef.current?.(null);
      rendererRef.current = null;
      renderer.dispose();
    };
  }, []);

  // White-balance eyedropper: while picking, a canvas click samples the source
  // pixel there and sets the temperature/tint that neutralise it.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isPickingWhiteBalance) return;

    const handlePick = (event: PointerEvent) => {
      const renderer = rendererRef.current;
      const { view, viewport, image } = useViewStore.getState();
      if (!renderer || !image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return; // clicked the background
      const at = sampleSourceUv(useEditStore.getState().geometry, uv);
      const rgb = renderer.readSourcePixel(at.x, at.y);
      if (rgb) {
        useEditStore.getState().setParams(neutralizingWhiteBalance(rgb));
        useEditStore.getState().commit('White balance');
      }
      useToolStore.getState().stopWhiteBalancePick();
    };

    canvas.addEventListener('pointerdown', handlePick);
    return () => canvas.removeEventListener('pointerdown', handlePick);
  }, [isPickingWhiteBalance]);

  // Colour-range mask eyedropper: sample the clicked source pixel as the selected
  // mask's target colour.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isPickingMaskColor) return;

    const handlePick = (event: PointerEvent) => {
      const renderer = rendererRef.current;
      const { view, viewport, image } = useViewStore.getState();
      if (!renderer || !image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      const at = sampleSourceUv(useEditStore.getState().geometry, uv);
      const rgb = renderer.readSourcePixel(at.x, at.y);
      const { selectedId: id, componentId } = useMaskUiStore.getState();
      const local = useEditStore.getState().locals.find((l) => l.id === id);
      const mask = local && maskOf(local, componentId);
      if (rgb && local && mask?.kind === 'colorRange') {
        useEditStore.getState().setLocalMask(local.id, { ...mask, color: rgb }, componentId);
        useEditStore.getState().commit('Mask colour');
      }
      useToolStore.getState().stopMaskColorPick();
    };

    canvas.addEventListener('pointerdown', handlePick);
    return () => canvas.removeEventListener('pointerdown', handlePick);
  }, [isPickingMaskColor]);

  // Brush mask: while brushing, canvas drags append soft dabs to the selected
  // brush mask. Hold Alt to erase. Pressure (when the device reports it) scales
  // the dab size. Coords are normalised image space so dabs survive zoom/pan.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isBrushingMask) return;

    const dabAt = (event: PointerEvent) => {
      const { view, viewport, image } = useViewStore.getState();
      if (!image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      const { selectedId: id, componentId } = useMaskUiStore.getState();
      const local = useEditStore.getState().locals.find((l) => l.id === id);
      const mask = local && maskOf(local, componentId);
      if (!local || mask?.kind !== 'brush') return;
      const pressure = event.pressure > 0 && event.pressure < 1 ? event.pressure : 1;
      const radius = useToolStore.getState().brushRadius * (0.5 + 0.5 * pressure);
      const dab = { x: uv.x, y: uv.y, radius, erase: event.altKey };
      useEditStore
        .getState()
        .setLocalMask(local.id, { ...mask, dabs: [...mask.dabs, dab] }, componentId);
    };

    let painting = false;
    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      painting = true;
      canvas.setPointerCapture?.(event.pointerId);
      dabAt(event);
    };
    const handleMove = (event: PointerEvent) => {
      if (painting) dabAt(event);
    };
    const handleUp = () => {
      if (!painting) return;
      painting = false;
      useEditStore.getState().commit('Brush mask');
    };

    canvas.addEventListener('pointerdown', handleDown);
    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerup', handleUp);
    canvas.addEventListener('pointercancel', handleUp);
    return () => {
      canvas.removeEventListener('pointerdown', handleDown);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerup', handleUp);
      canvas.removeEventListener('pointercancel', handleUp);
    };
  }, [isBrushingMask]);

  // Retouch: press on a blemish to place a heal/clone spot (auto source), then
  // drag to a clean area to choose where to sample from. One spot per gesture.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isRetouching) return;

    const uvAt = (event: PointerEvent) => {
      const { view, viewport, image } = useViewStore.getState();
      if (!image) return null;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return null;
      return uv;
    };

    let activeId: string | null = null;
    let moved = false;
    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const uv = uvAt(event);
      if (!uv) return;
      const { retouchKind, retouchRadius, retouchFeather } = useToolStore.getState();
      const dst = { x: uv.x, y: uv.y, r: retouchRadius };
      useEditStore.getState().addRetouch(retouchKind, dst, defaultSourceFor(dst), retouchFeather);
      activeId = useEditStore.getState().retouch.at(-1)?.id ?? null;
      moved = false;
      canvas.setPointerCapture?.(event.pointerId);
    };
    const handleMove = (event: PointerEvent) => {
      if (!activeId) return;
      const uv = uvAt(event);
      if (!uv) return;
      moved = true;
      useEditStore.getState().updateRetouch(activeId, { src: { x: uv.x, y: uv.y } });
    };
    const handleUp = () => {
      if (activeId && moved) useEditStore.getState().commit('Retouch source');
      activeId = null;
    };

    // The plain wheel (free since zoom moved to Ctrl+=/-) resizes the spot brush.
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      const tools = useToolStore.getState();
      tools.setRetouchRadius(tools.retouchRadius * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
    };

    canvas.addEventListener('pointerdown', handleDown);
    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerup', handleUp);
    canvas.addEventListener('pointercancel', handleUp);
    canvas.addEventListener('wheel', handleWheel);
    return () => {
      canvas.removeEventListener('pointerdown', handleDown);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerup', handleUp);
      canvas.removeEventListener('pointercancel', handleUp);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [isRetouching]);

  // Red-eye correction: a click places a correction spot at the clicked point.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isRedEyeing) return;
    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const { view, viewport, image } = useViewStore.getState();
      if (!image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      const { redEyeRadius } = useToolStore.getState();
      useEditStore.getState().addRedEye(uv.x, uv.y, redEyeRadius);
    };
    canvas.addEventListener('pointerdown', handleDown);
    return () => canvas.removeEventListener('pointerdown', handleDown);
  }, [isRedEyeing]);

  // TAT (Targeted Adjustment Tool): on pointerdown sample the hue of the clicked pixel,
  // then on pointermove up/down adjust that HSL channel's band value.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isTAT) return;
    let targetKey: string | null = null;
    let startY = 0;
    let startValue = 0;

    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const renderer = rendererRef.current;
      const { view, viewport, image } = useViewStore.getState();
      if (!renderer || !image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      const at = sampleSourceUv(useEditStore.getState().geometry, uv);
      const rgb = renderer.readSourcePixel(at.x, at.y);
      if (!rgb) return;
      const [r, g, b] = rgb;
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min;
      if (d < 0.03) return; // near-grey, no well-defined hue
      let h = 0;
      if (max === r) h = ((g - b) / d + 6) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = h * 60; // 0..360
      // Map hue to the HSL band name used in EDIT_RANGES
      const band =
        h < 15 || h >= 345
          ? 'Red'
          : h < 45
            ? 'Orange'
            : h < 75
              ? 'Yellow'
              : h < 165
                ? 'Green'
                : h < 195
                  ? 'Aqua'
                  : h < 255
                    ? 'Blue'
                    : h < 315
                      ? 'Purple'
                      : 'Magenta';
      const { tatMode } = useToolStore.getState();
      const channel = tatMode === 'hue' ? 'Hue' : tatMode === 'sat' ? 'Sat' : 'Lum';
      targetKey = `hsl${channel}${band}` as string;
      startY = event.clientY;
      startValue =
        (useEditStore.getState().params as unknown as Record<string, number>)[targetKey] ?? 0;
      canvas.setPointerCapture(event.pointerId);
    };

    const handleMove = (event: PointerEvent) => {
      if (!targetKey || event.buttons === 0) return;
      const delta = Math.round((startY - event.clientY) / 2); // drag up = increase
      const next = Math.max(-100, Math.min(100, startValue + delta));
      useEditStore.getState().setParam(targetKey as never, next as never);
    };

    const handleUp = () => {
      if (targetKey) {
        useEditStore.getState().commit('TAT');
        targetKey = null;
      }
    };

    canvas.addEventListener('pointerdown', handleDown);
    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerup', handleUp);
    canvas.addEventListener('pointercancel', handleUp);
    return () => {
      canvas.removeEventListener('pointerdown', handleDown);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerup', handleUp);
      canvas.removeEventListener('pointercancel', handleUp);
    };
  }, [isTAT]);

  // Remove: dragging paints the area to remove as dabs (shown by RemoveOverlay); nothing is
  // changed in the photo until the Remove button runs. Escape leaves the tool.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isRemoving) return;
    let painting = false;
    let last: { x: number; y: number } | null = null;

    const dabAt = (event: PointerEvent, stroke: boolean) => {
      const { view, viewport, image } = useViewStore.getState();
      if (!image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      const radius = useToolStore.getState().removeRadius;
      // Skip dabs that barely moved: the stroke stays a few hundred dabs, not thousands.
      const gap = Math.hypot(
        (uv.x - (last?.x ?? -1)) * image.width,
        (uv.y - (last?.y ?? -1)) * image.height,
      );
      if (!stroke && last && gap < (radius * Math.min(image.width, image.height)) / 4) return;
      last = uv;
      useToolStore.getState().addRemoveDab({ x: uv.x, y: uv.y, radius, erase: false, stroke });
    };
    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      painting = true;
      last = null;
      canvas.setPointerCapture?.(event.pointerId);
      dabAt(event, true);
    };
    const handleMove = (event: PointerEvent) => {
      if (painting) dabAt(event, false);
    };
    const handleUp = () => {
      painting = false;
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') useToolStore.getState().stopRemove();
    };
    canvas.addEventListener('pointerdown', handleDown);
    canvas.addEventListener('pointermove', handleMove);
    canvas.addEventListener('pointerup', handleUp);
    canvas.addEventListener('pointercancel', handleUp);
    window.addEventListener('keydown', handleKey);
    return () => {
      canvas.removeEventListener('pointerdown', handleDown);
      canvas.removeEventListener('pointermove', handleMove);
      canvas.removeEventListener('pointerup', handleUp);
      canvas.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isRemoving]);

  // Content-aware fill: a click removes a disc at the clicked point.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !isFilling || !onFillAt) return;
    const handleDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const { view, viewport, image } = useViewStore.getState();
      if (!image) return;
      const rect = canvas.getBoundingClientRect();
      const point = {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      };
      const uv = imagePointAt(view, point, viewport, image);
      if (uv.x < 0 || uv.x > 1 || uv.y < 0 || uv.y > 1) return;
      onFillAt(uv.x, uv.y);
    };
    canvas.addEventListener('pointerdown', handleDown);
    return () => canvas.removeEventListener('pointerdown', handleDown);
  }, [isFilling, onFillAt]);

  const [contextMenu, openContextMenu] = useContextMenu();
  const canvasMenu = (): ContextMenuItem[] => {
    const view = useViewStore.getState();
    const edit = useEditStore.getState();
    const canvas = canvasRef.current;
    const centre = { x: (canvas?.width ?? 0) / 2, y: (canvas?.height ?? 0) / 2 };
    return [
      { label: 'Fit to screen', shortcut: 'Ctrl+0', action: view.fit },
      { label: 'Fit ↔ 100%', shortcut: 'Z', action: () => view.toggleFitOneToOne() },
      { label: 'Zoom in', shortcut: 'Ctrl+=', action: () => view.zoomAt(1.25, centre) },
      { label: 'Zoom out', shortcut: 'Ctrl+-', action: () => view.zoomAt(0.8, centre) },
      { kind: 'separator' },
      {
        label: view.isShowingBefore ? 'Show after' : 'Show before',
        shortcut: '\\',
        action: view.toggleBefore,
      },
      {
        label: view.isSplitting ? 'Hide split view' : 'Split before/after',
        shortcut: 'Y',
        action: view.toggleSplit,
      },
      {
        label: view.isClippingShown ? 'Hide clipping' : 'Show clipping',
        shortcut: 'J',
        action: view.toggleClipping,
      },
      { kind: 'separator' },
      { label: 'Copy settings', shortcut: 'Ctrl+Shift+C', action: edit.copySettings },
      {
        label: 'Paste settings',
        shortcut: 'Ctrl+Shift+V',
        disabled: !edit.clipboard,
        action: () => void pasteSettingsToSelection(),
      },
      { label: 'Reset to defaults', action: edit.resetAll },
    ];
  };

  return (
    <div className={styles.root}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        data-has-image={hasImage}
        data-dragging={isDragging}
        data-picking={
          isPickingWhiteBalance ||
          isPickingMaskColor ||
          isBrushingMask ||
          isRetouching ||
          isRedEyeing ||
          isFilling ||
          isRemoving ||
          isTAT
        }
        aria-label="Photo"
        role="img"
        onContextMenu={(e) => {
          if (hasImage) openContextMenu(e, canvasMenu());
          else e.preventDefault();
        }}
      />
      {contextMenu}
      {hasImage && isShowingBefore && <span className={styles.badge}>Before</span>}
      {hasImage && isSplitting && (
        <div
          className={styles.splitDivider}
          style={{ left: `${splitX * 100}%` }}
          role="separator"
          aria-label="Before/after divider"
          onPointerDown={(event) => {
            (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={(event) => {
            if (event.buttons === 0) return;
            const canvas = canvasRef.current;
            if (!canvas) return;
            const rect = canvas.getBoundingClientRect();
            useViewStore.getState().setSplitX((event.clientX - rect.left) / rect.width);
          }}
        />
      )}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
