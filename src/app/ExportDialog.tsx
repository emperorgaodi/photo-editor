/**
 * The Export dialog: pick a format, quality (JPEG only) and an optional
 * long-edge cap, then save the rendered photo at full resolution.
 *
 * A modal over the app. Reads the current frame straight off the GPU via
 * `renderer.readImage()`, so the export reflects the edited image, never the
 * on-screen zoom (ARCHITECTURE §5 — offscreen targets ignore the view).
 *
 * All user-facing wording here is draft copy awaiting the owner's approval.
 */
import { useEffect, useRef, useState } from 'react';
import styles from '@/app/ExportDialog.module.css';
import type { Renderer } from '@/engine/renderer';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';
import { useViewStore } from '@/store/viewStore';
import {
  DEFAULT_EXPORT_OPTIONS,
  downloadBlob,
  encodeImage,
  exportFileName,
  resizeImageData,
  type ExportFormat,
} from '@/io/export';
import { serializeXmp, sidecarFileName } from '@/io/xmpSidecar';
import { useLibraryStore } from '@/store/libraryStore';

/** The slice of the renderer the dialog needs. */
export type ExportRenderer = Pick<Renderer, 'readImage' | 'imageSize' | 'capabilities'>;

export interface ExportDialogProps {
  renderer: ExportRenderer;
  /** Name of the photo on screen, used to name the download. */
  fileName: string | null;
  onClose: () => void;
}

const TITLE_ID = 'export-dialog-title';
const PREFS_KEY = 'lumina_export_prefs';
/** JPEG below this looks visibly degraded; full quality is the top of the range. */
const MIN_QUALITY = 0.5;

/** Saved export settings shape, stored in localStorage. */
export interface ExportPrefs {
  format: ExportFormat;
  quality: number;
  colorSpace: 'srgb' | 'display-p3';
  longEdge: number | null;
  outputSharpening?: number;
  filenameTemplate?: string;
  watermarkText?: string;
  watermarkOpacity?: number;
  watermarkPosition?: 'bottomRight' | 'bottomLeft' | 'topRight' | 'topLeft' | 'center';
}

export function loadExportPrefs(): ExportPrefs | null {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? (JSON.parse(raw) as ExportPrefs) : null;
  } catch {
    return null;
  }
}

function saveExportPrefs(prefs: ExportPrefs): void {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}
const QUALITY_STEP = 0.01;

export function ExportDialog({ renderer, fileName, onClose }: ExportDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const savedPrefs = loadExportPrefs();
  const [format, setFormat] = useState<ExportFormat>(savedPrefs?.format ?? DEFAULT_EXPORT_OPTIONS.format);
  const [quality, setQuality] = useState(savedPrefs?.quality ?? DEFAULT_EXPORT_OPTIONS.quality);
  const [colorSpace, setColorSpace] = useState<'srgb' | 'display-p3'>(savedPrefs?.colorSpace ?? 'srgb');
  const [isLongEdgeLimited, setIsLongEdgeLimited] = useState(savedPrefs?.longEdge != null);
  const [outputSharpening, setOutputSharpening] = useState<number>(savedPrefs?.outputSharpening ?? 0);
  const [filenameTemplate, setFilenameTemplate] = useState<string>(savedPrefs?.filenameTemplate ?? '');
  const [watermarkText, setWatermarkText] = useState<string>(savedPrefs?.watermarkText ?? '');
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(savedPrefs?.watermarkOpacity ?? 0.5);
  const [watermarkPosition, setWatermarkPosition] = useState<ExportPrefs['watermarkPosition']>(savedPrefs?.watermarkPosition ?? 'bottomRight');
  const [exportXmp, setExportXmp] = useState(false);
  const canP3 = renderer.capabilities?.isP3 ?? false;
  // The displayed size already reflects crop/rotate, so it is the true export size.
  const displayedSize = useViewStore((state) => state.image);
  const imageLongEdge = longEdgeOf(displayedSize);
  const [longEdge, setLongEdge] = useState(imageLongEdge);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Move focus into the modal on open and restore it to the opener on close.
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  async function handleExport(): Promise<void> {
    setIsExporting(true);
    setError(null);
    try {
      const editState = useEditStore.getState();
      const image = renderer.readImage(
        editState.params,
        editState.geometry,
        editState.curve,
        useLutStore.getState().cube,
        editState.locals,
        editState.retouch,
      );
      const sized = isLongEdgeLimited ? resizeImageData(image, longEdge) : image;
      const watermark = watermarkText ? { text: watermarkText, opacity: watermarkOpacity, position: watermarkPosition! } : undefined;
      const blob = await encodeImage(sized, { format, quality, colorSpace, outputSharpening, watermark });
      saveExportPrefs({ format, quality, colorSpace, longEdge: isLongEdgeLimited ? longEdge : null, outputSharpening, filenameTemplate, watermarkText, watermarkOpacity, watermarkPosition });
      const outName = exportFileName(fileName ?? 'photo', format, filenameTemplate || undefined);
      downloadBlob(blob, outName);
      if (exportXmp && fileName) {
        const photos = useLibraryStore.getState().photos;
        const photo = photos.find((p) => p.name === fileName);
        const xml = serializeXmp({ rating: photo?.rating, flag: photo?.flag, label: photo?.label }, fileName);
        downloadBlob(new Blob([xml], { type: 'application/rdf+xml' }), sidecarFileName(outName));
      }
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The photo could not be exported.');
    } finally {
      setIsExporting(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent): void {
    if (event.key === 'Escape' && !isExporting) onClose();
  }

  return (
    <div className={styles.backdrop} onClick={() => !isExporting && onClose()}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={TITLE_ID}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={TITLE_ID} className={styles.title}>
          Export photo
        </h2>

        <fieldset className={styles.field}>
          <legend className={styles.legend}>Format</legend>
          <div className={styles.formatRow}>
            <label className={styles.radio}>
              <input
                type="radio"
                name="export-format"
                checked={format === 'jpeg'}
                onChange={() => setFormat('jpeg')}
              />
              JPEG
            </label>
            <label className={styles.radio}>
              <input
                type="radio"
                name="export-format"
                checked={format === 'png'}
                onChange={() => setFormat('png')}
              />
              PNG
            </label>
            <label className={styles.radio}>
              <input
                type="radio"
                name="export-format"
                checked={format === 'webp'}
                onChange={() => setFormat('webp')}
              />
              WebP
            </label>
            <label className={styles.radio}>
              <input
                type="radio"
                name="export-format"
                checked={format === 'avif'}
                onChange={() => setFormat('avif')}
              />
              AVIF
            </label>
            <label className={styles.radio}>
              <input
                type="radio"
                name="export-format"
                checked={format === 'tiff'}
                onChange={() => setFormat('tiff')}
              />
              TIFF 16-bit
            </label>
          </div>
        </fieldset>

        {canP3 && (
          <fieldset className={styles.field}>
            <legend className={styles.legend}>Color space</legend>
            <div className={styles.formatRow}>
              <label className={styles.radio}>
                <input
                  type="radio"
                  name="export-colorspace"
                  checked={colorSpace === 'srgb'}
                  onChange={() => setColorSpace('srgb')}
                />
                sRGB
              </label>
              <label className={styles.radio}>
                <input
                  type="radio"
                  name="export-colorspace"
                  checked={colorSpace === 'display-p3'}
                  onChange={() => setColorSpace('display-p3')}
                />
                Display P3
              </label>
            </div>
          </fieldset>
        )}

        {(format === 'jpeg' || format === 'webp' || format === 'avif') && (
          <div className={styles.field}>
            <label className={styles.rowLabel} htmlFor="export-quality">
              <span>Quality</span>
              <span className={styles.value}>{Math.round(quality * 100)}%</span>
            </label>
            <input
              id="export-quality"
              type="range"
              min={MIN_QUALITY}
              max={1}
              step={QUALITY_STEP}
              value={quality}
              onChange={(event) => setQuality(Number(event.target.value))}
            />
          </div>
        )}

        <div className={styles.field}>
          <label className={styles.radio}>
            <input
              type="checkbox"
              checked={isLongEdgeLimited}
              onChange={(event) => setIsLongEdgeLimited(event.target.checked)}
            />
            Limit long edge
          </label>
          {isLongEdgeLimited && (
            <label className={styles.rowLabel} htmlFor="export-long-edge">
              <input
                id="export-long-edge"
                type="number"
                className={styles.number}
                min={1}
                max={imageLongEdge}
                value={longEdge}
                onChange={(event) => setLongEdge(clampLongEdge(event.target.value, imageLongEdge))}
              />
              <span className={styles.value}>px</span>
            </label>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.rowLabel} htmlFor="export-filename-template">
            <span>Filename template</span>
          </label>
          <input
            id="export-filename-template"
            type="text"
            className={styles.number}
            placeholder="{name} — tokens: {name} {date} {year} {month} {day}"
            value={filenameTemplate}
            onChange={(e) => setFilenameTemplate(e.target.value)}
            style={{ width: '100%' }}
          />
        </div>

        <fieldset className={styles.field}>
          <legend className={styles.legend}>Output sharpening</legend>
          <div className={styles.formatRow}>
            {([['None', 0], ['Low', 0.3], ['Standard', 0.6], ['High', 1]] as const).map(([label, val]) => (
              <label key={label} className={styles.radio}>
                <input
                  type="radio"
                  name="export-sharpening"
                  checked={outputSharpening === val}
                  onChange={() => setOutputSharpening(val)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className={styles.field}>
          <legend className={styles.legend}>Watermark</legend>
          <input
            type="text"
            className={styles.textInput}
            placeholder="Leave blank for no watermark"
            value={watermarkText}
            onChange={(e) => setWatermarkText(e.target.value)}
            aria-label="Watermark text"
          />
          {watermarkText && (
            <>
              <div className={styles.formatRow} style={{ marginTop: 6 }}>
                {(['bottomRight', 'bottomLeft', 'topRight', 'topLeft', 'center'] as const).map((pos) => (
                  <label key={pos} className={styles.radio}>
                    <input type="radio" name="watermark-pos" checked={watermarkPosition === pos} onChange={() => setWatermarkPosition(pos)} />
                    {pos === 'bottomRight' ? 'BR' : pos === 'bottomLeft' ? 'BL' : pos === 'topRight' ? 'TR' : pos === 'topLeft' ? 'TL' : 'Ctr'}
                  </label>
                ))}
              </div>
              <label className={styles.barControl} style={{ marginTop: 6 }}>
                Opacity
                <input type="range" min={0.1} max={1} step={0.05} value={watermarkOpacity} onChange={(e) => setWatermarkOpacity(Number(e.target.value))} style={{ marginLeft: 8, width: 100 }} />
                {Math.round(watermarkOpacity * 100)}%
              </label>
            </>
          )}
        </fieldset>

        <fieldset className={styles.field}>
          <legend className={styles.legend}>Sidecar</legend>
          <label className={styles.barControl}>
            <input type="checkbox" checked={exportXmp} onChange={(e) => setExportXmp(e.target.checked)} />
            Save XMP sidecar (rating, flag, label)
          </label>
        </fieldset>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            onClick={onClose}
            disabled={isExporting}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.primary}
            onClick={() => void handleExport()}
            disabled={isExporting}
          >
            {isExporting ? 'Exporting…' : 'Export'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Longest side of a photo, or a sensible default when its size is unknown. */
function longEdgeOf(size: { width: number; height: number } | null): number {
  return size ? Math.max(size.width, size.height) : 2048;
}

/** Keeps the typed long edge a whole number within 1..max. */
function clampLongEdge(raw: string, max: number): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return 1;
  return Math.min(max, Math.max(1, value));
}
