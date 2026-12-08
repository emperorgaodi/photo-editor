/**
 * Print layout: places a photo on a paper size with borders at a chosen DPI,
 * renders the page to a canvas, and hands it to the OS print dialog through a
 * hidden iframe (which also offers "Save as PDF"). All sizes are in inches
 * internally; pixels only appear once DPI is applied.
 */

export const MM_PER_IN = 25.4;

/**
 * Largest canvas we'll allocate. Safari/iOS refuse canvases above ~16.7 MP, so
 * bigger pages are rendered at a lower DPI instead of failing.
 */
export const MAX_CANVAS_PIXELS = 16_777_216;

export interface PaperSize {
  /** Inches. */
  w: number;
  /** Inches. */
  h: number;
}

export interface PaperPreset extends PaperSize {
  id: string;
  label: string;
}

const mm = (v: number) => v / MM_PER_IN;

export const PAPER_PRESETS: PaperPreset[] = [
  { id: '4x6', label: '4 × 6 in', w: 4, h: 6 },
  { id: '5x7', label: '5 × 7 in', w: 5, h: 7 },
  { id: '6x8', label: '6 × 8 in', w: 6, h: 8 },
  { id: '8x10', label: '8 × 10 in', w: 8, h: 10 },
  { id: '6x6', label: '6 × 6 in (square)', w: 6, h: 6 },
  { id: 'letter', label: 'Letter 8.5 × 11 in', w: 8.5, h: 11 },
  { id: 'a5', label: 'A5 148 × 210 mm', w: mm(148), h: mm(210) },
  { id: 'a4', label: 'A4 210 × 297 mm', w: mm(210), h: mm(297) },
  { id: 'a3', label: 'A3 297 × 420 mm', w: mm(297), h: mm(420) },
];

export type BorderUnit = 'mm' | 'in' | 'percent';

export interface BorderSpec {
  unit: BorderUnit;
  /** When true every side uses `top`. */
  uniform: boolean;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type Orientation = 'auto' | 'portrait' | 'landscape';

/** 'original' keeps the photo's shape, 'fill' crops to fill the area inside the borders. */
export type AspectChoice = 'original' | 'fill' | { w: number; h: number };

export interface PrintSettings {
  paper: PaperSize;
  orientation: Orientation;
  dpi: number;
  border: BorderSpec;
  aspect: AspectChoice;
  /** Photo size as a percent (1–100) of the largest fit inside the borders. Defaults to 100. */
  scale?: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PrintLayout {
  /** Page size in inches after orientation is applied. */
  pageW: number;
  pageH: number;
  /** DPI actually used (lower than requested when clamped). */
  dpi: number;
  clamped: boolean;
  canvasW: number;
  canvasH: number;
  /** Where the photo lands on the canvas, in output pixels. */
  photoRect: Rect;
  /** Which part of the source photo is used, in source pixels. */
  cropRect: Rect;
  sourceW: number;
  sourceH: number;
  /** Source pixels per printed inch — below `dpi` means the print is upscaled. */
  effectivePpi: number;
}

function borderInches(value: number, unit: BorderUnit, shortEdge: number): number {
  const v = Math.max(0, Number.isFinite(value) ? value : 0);
  if (unit === 'mm') return v / MM_PER_IN;
  if (unit === 'in') return v;
  return (v / 100) * shortEdge;
}

/**
 * Lays the photo out on the page. Returns null when the borders leave no room
 * for the photo or the inputs are unusable.
 */
export function computeLayout(
  settings: PrintSettings,
  sourceW: number,
  sourceH: number,
): PrintLayout | null {
  const { paper, orientation, border, aspect } = settings;
  if (!(paper.w > 0 && paper.h > 0 && settings.dpi > 0 && sourceW > 0 && sourceH > 0)) return null;

  const shortEdge = Math.min(paper.w, paper.h);
  const longEdge = Math.max(paper.w, paper.h);
  const isLandscape = orientation === 'landscape' || (orientation === 'auto' && sourceW > sourceH);
  const pageW = isLandscape ? longEdge : shortEdge;
  const pageH = isLandscape ? shortEdge : longEdge;

  let dpi = settings.dpi;
  let clamped = false;
  if (pageW * dpi * pageH * dpi > MAX_CANVAS_PIXELS) {
    dpi = Math.floor(Math.sqrt(MAX_CANVAS_PIXELS / (pageW * pageH)));
    clamped = true;
  }

  const side = (v: number) => borderInches(v, border.unit, shortEdge);
  const top = side(border.top);
  const right = side(border.uniform ? border.top : border.right);
  const bottom = side(border.uniform ? border.top : border.bottom);
  const left = side(border.uniform ? border.top : border.left);
  const areaW = pageW - left - right;
  const areaH = pageH - top - bottom;
  if (areaW <= 0 || areaH <= 0) return null;

  let ratio: number;
  if (aspect === 'original') {
    ratio = sourceW / sourceH;
  } else if (aspect === 'fill') {
    ratio = areaW / areaH;
  } else {
    if (!(aspect.w > 0 && aspect.h > 0)) return null;
    // Fixed ratios follow the page: 2:3 on a landscape page prints as 3:2.
    const r = Math.max(aspect.w, aspect.h) / Math.min(aspect.w, aspect.h);
    ratio = isLandscape ? r : 1 / r;
  }

  // Printed photo rectangle (inches). 'fill' insets by an equal amount on every
  // side as it scales down, so the margins stay uniform all around; other shapes
  // shrink about the centre, which keeps opposite margins equal.
  const scale = Math.min(1, Math.max(0.01, (settings.scale ?? 100) / 100));
  let pw: number, ph: number, px: number, py: number;
  if (aspect === 'fill') {
    const inset = ((1 - scale) * Math.min(areaW, areaH)) / 2;
    pw = areaW - 2 * inset;
    ph = areaH - 2 * inset;
    px = left + inset;
    py = top + inset;
  } else {
    const fitsWidth = ratio > areaW / areaH;
    pw = (fitsWidth ? areaW : areaH * ratio) * scale;
    ph = (fitsWidth ? areaW / ratio : areaH) * scale;
    px = left + (areaW - pw) / 2;
    py = top + (areaH - ph) / 2;
  }

  // Centre-crop the source to the printed rectangle's shape.
  const printedRatio = pw / ph;
  const sourceRatio = sourceW / sourceH;
  const sw = sourceRatio > printedRatio ? sourceH * printedRatio : sourceW;
  const sh = sourceRatio > printedRatio ? sourceH : sourceW / printedRatio;
  const cropRect = { x: (sourceW - sw) / 2, y: (sourceH - sh) / 2, w: sw, h: sh };

  return {
    pageW,
    pageH,
    dpi,
    clamped,
    canvasW: Math.round(pageW * dpi),
    canvasH: Math.round(pageH * dpi),
    photoRect: {
      x: Math.round(px * dpi),
      y: Math.round(py * dpi),
      w: Math.round(pw * dpi),
      h: Math.round(ph * dpi),
    },
    cropRect,
    sourceW,
    sourceH,
    effectivePpi: sw / pw,
  };
}

/**
 * Draws the page. `source` may be any size — the crop is scaled from the
 * layout's source dimensions. `maxSide` shrinks the output for previews.
 */
export function renderPrintCanvas(
  source: HTMLCanvasElement,
  layout: PrintLayout,
  borderColor: string,
  maxSide?: number,
  target: HTMLCanvasElement = document.createElement('canvas'),
): HTMLCanvasElement {
  const scale = maxSide ? Math.min(1, maxSide / Math.max(layout.canvasW, layout.canvasH)) : 1;
  target.width = Math.max(1, Math.round(layout.canvasW * scale));
  target.height = Math.max(1, Math.round(layout.canvasH * scale));
  const ctx = target.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the print layout.');
  ctx.fillStyle = borderColor;
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.imageSmoothingQuality = 'high';
  const k = source.width / layout.sourceW;
  const { cropRect: c, photoRect: p } = layout;
  ctx.drawImage(
    source,
    c.x * k,
    c.y * k,
    c.w * k,
    c.h * k,
    p.x * scale,
    p.y * scale,
    p.w * scale,
    p.h * scale,
  );
  return target;
}

/** Opens the OS print dialog for the rendered page at its physical size. */
export function printCanvas(
  canvas: HTMLCanvasElement,
  pageW: number,
  pageH: number,
): Promise<void> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not prepare the image for printing.'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText =
        'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
      const w = pageW.toFixed(3);
      const h = pageH.toFixed(3);
      iframe.srcdoc =
        `<!doctype html><html><head><style>` +
        `@page{size:${w}in ${h}in;margin:0}` +
        `html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}` +
        `img{display:block;width:100%;height:100%}` +
        `</style></head><body><img src="${url}" alt=""></body></html>`;
      iframe.onload = () => {
        const win = iframe.contentWindow;
        if (!win) {
          reject(new Error('Printing is not available here.'));
          return;
        }
        win.addEventListener(
          'afterprint',
          () => {
            URL.revokeObjectURL(url);
            iframe.remove();
          },
          { once: true },
        );
        win.focus();
        win.print();
        resolve();
      };
      document.body.appendChild(iframe);
    }, 'image/png');
  });
}

/** Copies rendered pixels into a canvas so they can be cropped/scaled with drawImage. */
export function imageDataToCanvas(image: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw the print layout.');
  ctx.putImageData(image, 0, 0);
  return canvas;
}
