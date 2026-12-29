/**
 * Print module: paper size, orientation, DPI, borders (mm / in / % of short
 * edge, uniform or per side), photo aspect ratio. The page preview redraws as
 * each setting changes. Prints through the OS dialog or saves the laid-out page
 * as a file.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import ex from '@/app/ExportDialog.module.css';
import styles from '@/app/PrintView.module.css';
import type { ExportRenderer } from '@/app/ExportDialog';
import { downloadBlob, encodeImage, exportFileName } from '@/io/export';
import {
  MM_PER_IN,
  PAPER_PRESETS,
  computeLayout,
  imageDataToCanvas,
  printCanvas,
  renderPrintCanvas,
  type AspectChoice,
  type BorderSpec,
  type BorderUnit,
  type Orientation,
  type PrintSettings,
} from '@/io/printLayout';
import { withoutSections } from '@/edits/sections';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';
import { useUiStore } from '@/store/uiStore';
import { useViewStore } from '@/store/viewStore';

export interface PrintViewProps {
  renderer: ExportRenderer | null;
  hasImage: boolean;
  fileName: string | null;
}

type FileFormat = 'jpeg' | 'png' | 'tiff';

interface PrintPrefs {
  paperId: string;
  customW: number;
  customH: number;
  customUnit: 'in' | 'mm';
  orientation: Orientation;
  dpi: number;
  dpiCustom: boolean;
  border: BorderSpec;
  borderColor: string;
  aspect: string;
  customAspectW: number;
  customAspectH: number;
  scale: number;
  fileFormat: FileFormat;
}

const PREFS_KEY = 'lumina_print_prefs';
const PREVIEW_SIDE = 1000;
const PREVIEW_SOURCE_SIDE = 1200;
const DPI_PRESETS = [150, 240, 300, 600];
const ASPECTS: [string, string][] = [
  ['original', 'Original'],
  ['fill', 'Fill paper'],
  ['1:1', '1:1'],
  ['4:5', '4:5'],
  ['2:3', '2:3'],
  ['3:4', '3:4'],
  ['5:7', '5:7'],
  ['16:9', '16:9'],
  ['custom', 'Custom'],
];

const DEFAULT_PREFS: PrintPrefs = {
  paperId: '4x6',
  customW: 4,
  customH: 6,
  customUnit: 'in',
  orientation: 'auto',
  dpi: 300,
  dpiCustom: false,
  border: { unit: 'mm', uniform: true, top: 5, right: 5, bottom: 5, left: 5 },
  borderColor: '#ffffff',
  aspect: 'original',
  customAspectW: 3,
  customAspectH: 2,
  scale: 100,
  fileFormat: 'jpeg',
};

function loadPrefs(): PrintPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<PrintPrefs>) } : DEFAULT_PREFS;
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: PrintPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

function toSettings(p: PrintPrefs): PrintSettings {
  const preset = PAPER_PRESETS.find((x) => x.id === p.paperId);
  const k = p.customUnit === 'mm' ? 1 / MM_PER_IN : 1;
  const paper = preset ?? { w: p.customW * k, h: p.customH * k };
  let aspect: AspectChoice;
  if (p.aspect === 'original' || p.aspect === 'fill') aspect = p.aspect;
  else if (p.aspect === 'custom') aspect = { w: p.customAspectW, h: p.customAspectH };
  else {
    const [w, h] = p.aspect.split(':').map(Number);
    aspect = { w: w!, h: h! };
  }
  return {
    paper,
    orientation: p.orientation,
    dpi: p.dpi,
    border: p.border,
    aspect,
    scale: p.scale,
  };
}

/** Reads the edited photo once; a small copy keeps the live preview cheap. */
function readSource(renderer: ExportRenderer) {
  try {
    const s = useEditStore.getState();
    const { params, curve } = withoutSections(
      s.params,
      s.curve,
      useUiStore.getState().disabledSections,
    );
    const image = renderer.readImage(
      params,
      s.geometry,
      curve,
      useLutStore.getState().cube,
      s.locals,
      s.retouch,
      s.redEye,
    );
    const full = imageDataToCanvas(image);
    const scale = Math.min(1, PREVIEW_SOURCE_SIDE / Math.max(full.width, full.height));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(full.width * scale));
    small.height = Math.max(1, Math.round(full.height * scale));
    small.getContext('2d')?.drawImage(full, 0, 0, small.width, small.height);
    return { full, small, error: null };
  } catch (caught) {
    return {
      full: null,
      small: null,
      error: caught instanceof Error ? caught.message : 'The photo could not be read.',
    };
  }
}

const num = (v: string) => Number(v);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Keeps the physical size when the unit changes, so 10 mm doesn't become 10 in. */
function convertLength(v: number, from: BorderUnit, to: BorderUnit, shortEdgeIn: number): number {
  const inches = from === 'mm' ? v / MM_PER_IN : from === 'in' ? v : (v / 100) * shortEdgeIn;
  return round2(
    to === 'mm' ? inches * MM_PER_IN : to === 'in' ? inches : (inches / shortEdgeIn) * 100,
  );
}

const NO_SOURCE = { full: null, small: null, error: null } as const;

export function PrintView({ renderer, hasImage, fileName }: PrintViewProps) {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const image = useViewStore((state) => state.image);
  const [source, setSource] = useState<ReturnType<typeof readSource> | typeof NO_SOURCE>(NO_SOURCE);
  const [prefs, setPrefs] = useState<PrintPrefs>(loadPrefs);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Read the edited photo whenever the photo (or the renderer holding it) changes.
  useEffect(() => {
    const next = renderer && hasImage ? readSource(renderer) : NO_SOURCE;
    setSource(next);
    setError(next.error);
  }, [renderer, hasImage, image]);

  const update = (patch: Partial<PrintPrefs>) => setPrefs((p) => ({ ...p, ...patch }));
  const updateBorder = (patch: Partial<BorderSpec>) =>
    setPrefs((p) => ({ ...p, border: { ...p.border, ...patch } }));

  const layout = useMemo(
    () =>
      source.full ? computeLayout(toSettings(prefs), source.full.width, source.full.height) : null,
    [prefs, source.full],
  );

  useEffect(() => savePrefs(prefs), [prefs]);

  useEffect(() => {
    if (layout && source.small && previewRef.current) {
      renderPrintCanvas(source.small, layout, prefs.borderColor, PREVIEW_SIDE, previewRef.current);
    }
  }, [layout, source.small, prefs.borderColor]);

  async function run(action: 'print' | 'save'): Promise<void> {
    if (!layout || !source.full) return;
    setIsBusy(true);
    setError(null);
    try {
      const page = renderPrintCanvas(source.full, layout, prefs.borderColor);
      if (action === 'print') {
        await printCanvas(page, layout.pageW, layout.pageH);
      } else {
        const ctx = page.getContext('2d')!;
        const data = ctx.getImageData(0, 0, page.width, page.height);
        const blob = await encodeImage(data, { format: prefs.fileFormat, quality: 0.95 });
        const name = exportFileName(fileName ?? 'photo', prefs.fileFormat).replace(
          /(\.\w+)$/,
          '_print$1',
        );
        downloadBlob(blob, name);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Printing failed.');
    } finally {
      setIsBusy(false);
    }
  }

  const isCustomPaper = !PAPER_PRESETS.some((p) => p.id === prefs.paperId);
  const b = prefs.border;
  const paperIn = toSettings(prefs).paper;
  const shortEdgeIn = Math.min(paperIn.w, paperIn.h) || 1;

  function changePaperUnit(to: 'in' | 'mm'): void {
    const c = (v: number) => convertLength(v, prefs.customUnit, to, 1);
    update({ customUnit: to, customW: c(prefs.customW), customH: c(prefs.customH) });
  }

  function changeBorderUnit(to: BorderUnit): void {
    const c = (v: number) => convertLength(v, b.unit, to, shortEdgeIn);
    updateBorder({
      unit: to,
      top: c(b.top),
      right: c(b.right),
      bottom: c(b.bottom),
      left: c(b.left),
    });
  }
  const lowPpi = layout && layout.effectivePpi < layout.dpi;
  const borderMax = b.unit === 'percent' ? 25 : b.unit === 'in' ? 2 : 50;
  const borderStep = b.unit === 'in' ? 0.01 : 0.1;

  return (
    <div className={styles.view}>
      <div className={styles.body}>
        <div className={styles.controls}>
          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-paper">
              Paper:
            </label>
            <select
              id="print-paper"
              className={ex.sel}
              value={isCustomPaper ? 'custom' : prefs.paperId}
              onChange={(e) => update({ paperId: e.target.value })}
            >
              {PAPER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </div>
          {isCustomPaper && (
            <div className={ex.formRow}>
              <span className={ex.rowKey}>Size:</span>
              <input
                type="number"
                aria-label="Paper width"
                className={ex.numBox}
                min={0.5}
                step={0.1}
                value={prefs.customW}
                onChange={(e) => update({ customW: num(e.target.value) })}
              />
              <span className={styles.times}>×</span>
              <input
                type="number"
                aria-label="Paper height"
                className={ex.numBox}
                min={0.5}
                step={0.1}
                value={prefs.customH}
                onChange={(e) => update({ customH: num(e.target.value) })}
              />
              <select
                aria-label="Paper unit"
                className={ex.sel}
                style={{ minWidth: 0 }}
                value={prefs.customUnit}
                onChange={(e) => changePaperUnit(e.target.value as 'in' | 'mm')}
              >
                <option value="in">in</option>
                <option value="mm">mm</option>
              </select>
            </div>
          )}

          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-orientation">
              Orientation:
            </label>
            <select
              id="print-orientation"
              className={ex.sel}
              value={prefs.orientation}
              onChange={(e) => update({ orientation: e.target.value as Orientation })}
            >
              <option value="auto">Auto (match photo)</option>
              <option value="portrait">Portrait</option>
              <option value="landscape">Landscape</option>
            </select>
          </div>

          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-dpi">
              Resolution:
            </label>
            <select
              id="print-dpi"
              className={ex.sel}
              value={prefs.dpiCustom ? 'custom' : String(prefs.dpi)}
              onChange={(e) =>
                e.target.value === 'custom'
                  ? update({ dpiCustom: true })
                  : update({ dpiCustom: false, dpi: num(e.target.value) })
              }
            >
              {DPI_PRESETS.map((d) => (
                <option key={d} value={d}>
                  {d} DPI
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
            {prefs.dpiCustom && (
              <>
                <input
                  type="number"
                  aria-label="Custom DPI"
                  className={ex.numBox}
                  min={36}
                  max={1200}
                  value={prefs.dpi}
                  onChange={(e) => update({ dpi: num(e.target.value) })}
                />
                <span className={ex.unit}>DPI</span>
              </>
            )}
          </div>

          <div className={ex.formRow}>
            <span className={ex.rowKey}>Border:</span>
            {b.uniform && (
              <input
                type="number"
                aria-label="Border size"
                className={ex.numBox}
                min={0}
                step={b.unit === 'in' ? 0.05 : 1}
                value={b.top}
                onChange={(e) => updateBorder({ top: num(e.target.value) })}
              />
            )}
            <select
              aria-label="Border unit"
              className={ex.sel}
              style={{ minWidth: 0 }}
              value={b.unit}
              onChange={(e) => changeBorderUnit(e.target.value as BorderUnit)}
            >
              <option value="mm">mm</option>
              <option value="in">in</option>
              <option value="percent">% of short edge</option>
            </select>
          </div>
          {b.uniform && (
            <div className={ex.formRow}>
              <span className={ex.rowKey} />
              <input
                type="range"
                aria-label="Border size slider"
                className={styles.slider}
                min={0}
                max={borderMax}
                step={borderStep}
                value={Math.min(b.top, borderMax)}
                onChange={(e) => updateBorder({ top: num(e.target.value) })}
              />
            </div>
          )}
          <div className={ex.formRow}>
            <span className={ex.rowKey} />
            <label className={ex.checkLabel}>
              <input
                type="checkbox"
                checked={!b.uniform}
                onChange={(e) =>
                  updateBorder(
                    e.target.checked
                      ? { uniform: false, right: b.top, bottom: b.top, left: b.top }
                      : { uniform: true },
                  )
                }
              />
              Different per side
            </label>
          </div>
          {!b.uniform && (
            <div className={ex.formRow}>
              <span className={`${ex.rowKey} ${styles.spacer}`} />
              {(['top', 'right', 'bottom', 'left'] as const).map((sideKey) => (
                <label key={sideKey} className={styles.sideLabel}>
                  {sideKey[0]!.toUpperCase()}{' '}
                  <input
                    type="number"
                    aria-label={`Border ${sideKey}`}
                    className={`${ex.numBox} ${styles.sideBox}`}
                    min={0}
                    step={b.unit === 'in' ? 0.05 : 1}
                    value={b[sideKey]}
                    onChange={(e) => updateBorder({ [sideKey]: num(e.target.value) })}
                  />
                </label>
              ))}
            </div>
          )}
          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-border-color">
              Border colour:
            </label>
            <input
              id="print-border-color"
              type="color"
              value={prefs.borderColor}
              onChange={(e) => update({ borderColor: e.target.value })}
            />
          </div>

          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-aspect">
              Photo shape:
            </label>
            <select
              id="print-aspect"
              className={ex.sel}
              value={prefs.aspect}
              onChange={(e) => update({ aspect: e.target.value })}
            >
              {ASPECTS.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
            {prefs.aspect === 'custom' && (
              <>
                <input
                  type="number"
                  aria-label="Aspect width"
                  className={`${ex.numBox} ${styles.sideBox}`}
                  min={1}
                  value={prefs.customAspectW}
                  onChange={(e) => update({ customAspectW: num(e.target.value) })}
                />
                <span className={styles.times}>:</span>
                <input
                  type="number"
                  aria-label="Aspect height"
                  className={`${ex.numBox} ${styles.sideBox}`}
                  min={1}
                  value={prefs.customAspectH}
                  onChange={(e) => update({ customAspectH: num(e.target.value) })}
                />
              </>
            )}
          </div>

          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-scale">
              Scale:
            </label>
            <input
              id="print-scale"
              type="number"
              aria-label="Scale percent"
              className={ex.numBox}
              min={1}
              max={100}
              step={1}
              value={prefs.scale}
              onChange={(e) =>
                update({ scale: Math.min(100, Math.max(1, Math.round(num(e.target.value)) || 1)) })
              }
            />
            <span className={ex.unit}>%</span>
          </div>
          <div className={ex.formRow}>
            <span className={ex.rowKey} />
            <input
              type="range"
              aria-label="Scale slider"
              className={styles.slider}
              min={1}
              max={100}
              step={1}
              value={prefs.scale}
              onChange={(e) => update({ scale: num(e.target.value) })}
            />
          </div>

          <div className={ex.formRow}>
            <label className={ex.rowKey} htmlFor="print-format">
              Save as:
            </label>
            <select
              id="print-format"
              className={ex.sel}
              value={prefs.fileFormat}
              onChange={(e) => update({ fileFormat: e.target.value as FileFormat })}
            >
              <option value="jpeg">JPEG</option>
              <option value="png">PNG</option>
              <option value="tiff">TIFF</option>
            </select>
          </div>
        </div>

        <div className={styles.previewPane}>
          {layout ? (
            <>
              <canvas ref={previewRef} className={styles.preview} aria-label="Print preview" />
              <p className={styles.info}>
                {layout.canvasW} × {layout.canvasH} px at {layout.dpi} DPI · photo{' '}
                {(layout.photoRect.w / layout.dpi).toFixed(2)} ×{' '}
                {(layout.photoRect.h / layout.dpi).toFixed(2)} in
              </p>
              {layout.clamped && (
                <p className={styles.warn}>
                  Reduced to {layout.dpi} DPI — the browser can't draw a page this large.
                </p>
              )}
              {lowPpi && (
                <p className={styles.warn}>
                  Photo is upscaled ({Math.round(layout.effectivePpi)} ppi) and may look soft up
                  close.
                </p>
              )}
            </>
          ) : (
            <p className={styles.warn}>
              {source.full
                ? 'Borders leave no room for the photo — check the sizes.'
                : 'No photo to print.'}
            </p>
          )}
        </div>
      </div>

      {error && (
        <p className={ex.error} role="alert">
          {error}
        </p>
      )}

      <div className={ex.footer}>
        <span />
        <div className={ex.footerRight}>
          <button
            type="button"
            className={ex.secondary}
            onClick={() => void run('save')}
            disabled={isBusy || !layout}
          >
            Save file
          </button>
          <button
            type="button"
            className={ex.primary}
            onClick={() => void run('print')}
            disabled={isBusy || !layout}
          >
            {isBusy ? 'Preparing…' : 'Print…'}
          </button>
        </div>
      </div>
    </div>
  );
}
