/**
 * Export dialog — Lightroom-style two-column layout.
 * Left: preset sidebar. Right: collapsible setting sections.
 */
import { useEffect, useRef, useState } from 'react';
import styles from '@/app/ExportDialog.module.css';
import {
  chooseExportName,
  openExportFolder,
  writeExport,
  type ExistingFiles,
} from '@/app/exportFiles';
import { getCurrentPhotoId } from '@/app/editPersistence';
import type { Renderer } from '@/engine/renderer';
import { withoutSections } from '@/edits/sections';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';
import { useUiStore } from '@/store/uiStore';
import { useViewStore } from '@/store/viewStore';
import {
  DEFAULT_EXPORT_OPTIONS,
  encodeImage,
  exportFileName,
  resizeImageData,
  type ExportFormat,
} from '@/io/export';
import { serializeXmp, sidecarFileName } from '@/io/xmpSidecar';
import { useLibraryStore } from '@/store/libraryStore';
import { isDirectoryPickerSupported } from '@/library/importFolder';

// ponytail: remembered for the session only; persist the handle in IndexedDB if users want it across restarts.
let chosenFolder: FileSystemDirectoryHandle | null = null;

export type ExportRenderer = Pick<Renderer, 'readImage' | 'imageSize' | 'capabilities'>;

export interface ExportDialogProps {
  renderer: ExportRenderer;
  fileName: string | null;
  onClose: () => void;
}

const TITLE_ID = 'export-dialog-title';
const PREFS_KEY = 'lumina_export_prefs';
const PRESETS_KEY = 'lumina_export_presets';
const MIN_QUALITY = 0.5;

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
  extensions?: 'lowercase' | 'uppercase';
  existingFiles?: ExistingFiles;
}

/** A named copy of everything in the dialog except the folder, which is picked per session. */
interface ExportPreset extends ExportPrefs {
  name: string;
  subfolder: string;
  useSubfolder: boolean;
  exportXmp: boolean;
}

function loadExportPresets(): ExportPreset[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]');
    return Array.isArray(parsed) ? (parsed as ExportPreset[]) : [];
  } catch {
    return [];
  }
}

/** The file name `prefs` gives a photo. */
export function exportNameFor(sourceName: string, prefs: ExportPrefs): string {
  const name = exportFileName(sourceName, prefs.format, prefs.filenameTemplate || undefined);
  if (prefs.extensions !== 'uppercase') return name;
  const dot = name.lastIndexOf('.');
  return name.slice(0, dot) + name.slice(dot).toUpperCase();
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
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

/** Renders the open photo with its edits and encodes it as `prefs` asks. */
export async function renderExport(
  renderer: Pick<Renderer, 'readImage'>,
  prefs: ExportPrefs,
): Promise<Blob> {
  const edit = useEditStore.getState();
  const { params, curve, locals, redEye } = withoutSections(
    edit,
    useUiStore.getState().disabledSections,
  );
  const image = renderer.readImage(
    params,
    edit.geometry,
    curve,
    useLutStore.getState().cube,
    locals,
    edit.retouch,
    redEye,
  );
  const { watermarkText, watermarkOpacity = 0.5, watermarkPosition = 'bottomRight' } = prefs;
  return encodeImage(prefs.longEdge ? resizeImageData(image, prefs.longEdge) : image, {
    format: prefs.format,
    quality: prefs.quality,
    colorSpace: prefs.colorSpace,
    outputSharpening: prefs.outputSharpening,
    watermark: watermarkText
      ? { text: watermarkText, opacity: watermarkOpacity, position: watermarkPosition }
      : undefined,
  });
}

const QUALITY_STEP = 0.01;
type Section =
  'location' | 'naming' | 'fileSettings' | 'imageSize' | 'sharpening' | 'watermark' | 'metadata';

const SECTION_LABELS: Record<Section, string> = {
  location: 'Export Location',
  naming: 'File Naming',
  fileSettings: 'File Settings',
  imageSize: 'Image Sizing',
  sharpening: 'Output Sharpening',
  watermark: 'Watermark',
  metadata: 'Metadata',
};

export function ExportDialog({ renderer, fileName, onClose }: ExportDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const savedPrefs = loadExportPrefs();
  const [format, setFormat] = useState<ExportFormat>(
    savedPrefs?.format ?? DEFAULT_EXPORT_OPTIONS.format,
  );
  const [quality, setQuality] = useState(savedPrefs?.quality ?? DEFAULT_EXPORT_OPTIONS.quality);
  const [colorSpace, setColorSpace] = useState<'srgb' | 'display-p3'>(
    savedPrefs?.colorSpace ?? 'srgb',
  );
  const [isLongEdgeLimited, setIsLongEdgeLimited] = useState(savedPrefs?.longEdge != null);
  const [outputSharpening, setOutputSharpening] = useState<number>(
    savedPrefs?.outputSharpening ?? 0,
  );
  const [filenameTemplate, setFilenameTemplate] = useState<string>(
    savedPrefs?.filenameTemplate ?? '',
  );
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(chosenFolder);
  const [subfolder, setSubfolder] = useState('edited');
  const [useSubfolder, setUseSubfolder] = useState(true);
  const [existingFiles, setExistingFiles] = useState<ExistingFiles>(
    savedPrefs?.existingFiles ?? 'ask',
  );
  const [renameFiles, setRenameFiles] = useState(!!savedPrefs?.filenameTemplate);
  const [extensions, setExtensions] = useState<'lowercase' | 'uppercase'>(
    savedPrefs?.extensions ?? 'lowercase',
  );
  const [presets, setPresets] = useState(loadExportPresets);
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null);
  const [watermarkText, setWatermarkText] = useState<string>(savedPrefs?.watermarkText ?? '');
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(
    savedPrefs?.watermarkOpacity ?? 0.5,
  );
  const [watermarkPosition, setWatermarkPosition] = useState<ExportPrefs['watermarkPosition']>(
    savedPrefs?.watermarkPosition ?? 'bottomRight',
  );
  const [exportXmp, setExportXmp] = useState(false);
  const canP3 = renderer.capabilities?.isP3 ?? false;
  const displayedSize = useViewStore((state) => state.image);
  const imageLongEdge = longEdgeOf(displayedSize);
  const [longEdge, setLongEdge] = useState(imageLongEdge);
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Set<Section>>(
    new Set<Section>(['location', 'naming', 'fileSettings']),
  );

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);

  const prefs: ExportPrefs = {
    format,
    quality,
    colorSpace,
    longEdge: isLongEdgeLimited ? longEdge : null,
    outputSharpening,
    filenameTemplate: renameFiles ? filenameTemplate : '',
    watermarkText,
    watermarkOpacity,
    watermarkPosition,
    extensions,
    existingFiles,
  };

  function storePresets(next: ExportPreset[]): void {
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(next));
    } catch {
      setError('The preset could not be saved.');
      return;
    }
    setPresets(next);
  }

  function addPreset(): void {
    const name = window.prompt('Preset name')?.trim();
    if (!name) return;
    const preset = { ...prefs, name, subfolder, useSubfolder, exportXmp };
    storePresets([...presets.filter((p) => p.name !== name), preset]);
    setSelectedPreset(name);
  }

  function removePreset(): void {
    storePresets(presets.filter((p) => p.name !== selectedPreset));
    setSelectedPreset(null);
  }

  function applyPreset(preset: ExportPreset): void {
    setSelectedPreset(preset.name);
    setFormat(preset.format);
    setQuality(preset.quality);
    setColorSpace(preset.colorSpace);
    setIsLongEdgeLimited(preset.longEdge !== null);
    if (preset.longEdge !== null) setLongEdge(Math.min(preset.longEdge, imageLongEdge));
    setOutputSharpening(preset.outputSharpening ?? 0);
    setRenameFiles(!!preset.filenameTemplate);
    setFilenameTemplate(preset.filenameTemplate ?? '');
    setWatermarkText(preset.watermarkText ?? '');
    setWatermarkOpacity(preset.watermarkOpacity ?? 0.5);
    setWatermarkPosition(preset.watermarkPosition ?? 'bottomRight');
    setExtensions(preset.extensions ?? 'lowercase');
    setExistingFiles(preset.existingFiles ?? 'ask');
    setSubfolder(preset.subfolder);
    setUseSubfolder(preset.useSubfolder);
    setExportXmp(preset.exportXmp);
  }

  async function handleExport(): Promise<void> {
    setIsExporting(true);
    setError(null);
    try {
      const writesSidecar = exportXmp && !!fileName;
      const sub = useSubfolder ? subfolder.trim() || null : null;
      const dir = await openExportFolder(folder, sub);
      const outName = await chooseExportName(
        dir,
        exportNameFor(fileName ?? 'photo', prefs),
        existingFiles,
        (taken) => window.confirm(`"${taken}" already exists. Replace it?`),
        (name) => (writesSidecar ? [name, sidecarFileName(name)] : [name]),
      );
      if (outName === null) {
        // Declined: stay open so another name or folder can be chosen.
        if (existingFiles === 'skip') onClose();
        return;
      }
      const blob = await renderExport(renderer, prefs);
      saveExportPrefs(prefs);
      await writeExport(dir, { name: outName, blob });
      if (writesSidecar) {
        const photos = useLibraryStore.getState().photos;
        const photo = photos.find((p) => p.id === getCurrentPhotoId());
        const xml = serializeXmp(
          { rating: photo?.rating, flag: photo?.flag, label: photo?.label },
          fileName,
        );
        await writeExport(dir, {
          name: sidecarFileName(outName),
          blob: new Blob([xml], { type: 'application/rdf+xml' }),
        });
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

  function toggleSection(s: Section): void {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  }

  const exampleName = exportNameFor(fileName ?? 'IMG09321', prefs);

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
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.titleBar}>
          <h2 id={TITLE_ID} className={styles.title}>
            Export One File
          </h2>
        </div>

        <div className={styles.body}>
          {/* Left: preset sidebar */}
          <div className={styles.sidebar}>
            <div className={styles.sidebarLabel}>Preset:</div>
            <div className={styles.presetList}>
              <div className={styles.presetGroup}>▼ User Presets</div>
              {presets.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  className={styles.presetItem}
                  aria-pressed={preset.name === selectedPreset}
                  onClick={() => applyPreset(preset)}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <div className={styles.sidebarActions}>
              <button type="button" className={styles.sidebarBtn} onClick={addPreset}>
                Add
              </button>
              <button
                type="button"
                className={styles.sidebarBtn}
                disabled={selectedPreset === null}
                onClick={removePreset}
              >
                Remove
              </button>
            </div>
          </div>

          {/* Right: collapsible sections */}
          <div className={styles.sections}>
            {/* Export Location */}
            <SectionWrap
              label={SECTION_LABELS.location}
              open={openSections.has('location')}
              onToggle={() => toggleSection('location')}
            >
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Export To:</span>
                <select
                  className={styles.sel}
                  value={folder ? 'folder' : 'downloads'}
                  onChange={(e) => {
                    if (e.target.value === 'downloads') {
                      chosenFolder = null;
                      setFolder(null);
                    }
                  }}
                >
                  <option value="downloads">Downloads folder</option>
                  {folder && <option value="folder">Chosen folder</option>}
                </select>
              </div>
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Folder:</span>
                <span className={styles.pathText}>{folder ? folder.name : '~/Downloads'}</span>
                <button
                  type="button"
                  className={styles.chooseBtn}
                  disabled={!isDirectoryPickerSupported()}
                  title={
                    isDirectoryPickerSupported()
                      ? undefined
                      : 'Choosing a folder needs Chrome or Edge; this browser saves to Downloads.'
                  }
                  onClick={async () => {
                    try {
                      const picked = await window.showDirectoryPicker({ mode: 'readwrite' });
                      chosenFolder = picked;
                      setFolder(picked);
                    } catch {
                      /* user cancelled the picker */
                    }
                  }}
                >
                  Choose…
                </button>
              </div>
              <div className={styles.formRow}>
                <label className={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={useSubfolder}
                    onChange={(e) => setUseSubfolder(e.target.checked)}
                  />
                  Put in Subfolder:
                </label>
                {useSubfolder && (
                  <input
                    type="text"
                    className={styles.textBox}
                    value={subfolder}
                    onChange={(e) => setSubfolder(e.target.value)}
                  />
                )}
              </div>
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Existing Files:</span>
                <select
                  className={styles.sel}
                  value={folder ? existingFiles : 'rename'}
                  disabled={!folder}
                  title={folder ? undefined : 'Downloads always get a unique name.'}
                  onChange={(e) => setExistingFiles(e.target.value as ExistingFiles)}
                >
                  <option value="ask">Ask what to do</option>
                  <option value="overwrite">Overwrite without warning</option>
                  <option value="skip">Skip</option>
                  <option value="rename">Use unique names</option>
                </select>
              </div>
            </SectionWrap>

            {/* File Naming */}
            <SectionWrap
              label={SECTION_LABELS.naming}
              open={openSections.has('naming')}
              onToggle={() => toggleSection('naming')}
            >
              <div className={styles.formRow}>
                <label className={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={renameFiles}
                    onChange={(e) => setRenameFiles(e.target.checked)}
                  />
                  Rename To:
                </label>
                {renameFiles && (
                  <input
                    type="text"
                    className={styles.textBox}
                    placeholder="{name} — tokens: {name} {date} {year}"
                    value={filenameTemplate}
                    onChange={(e) => setFilenameTemplate(e.target.value)}
                  />
                )}
              </div>
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Example:</span>
                <span className={styles.exampleText}>{exampleName}</span>
                <span className={styles.rowKey} style={{ marginLeft: 'auto' }}>
                  Extensions:
                </span>
                <select
                  className={styles.sel}
                  value={extensions}
                  onChange={(e) => setExtensions(e.target.value as 'lowercase' | 'uppercase')}
                >
                  <option value="lowercase">Lowercase</option>
                  <option value="uppercase">Uppercase</option>
                </select>
              </div>
            </SectionWrap>

            {/* File Settings */}
            <SectionWrap
              label={SECTION_LABELS.fileSettings}
              open={openSections.has('fileSettings')}
              onToggle={() => toggleSection('fileSettings')}
            >
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Image Format:</span>
                <select
                  className={styles.sel}
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ExportFormat)}
                >
                  <option value="jpeg">JPEG</option>
                  <option value="png">PNG</option>
                  <option value="webp">WebP</option>
                  <option value="avif">AVIF</option>
                  <option value="tiff">TIFF 16-bit</option>
                </select>
              </div>
              {(format === 'jpeg' || format === 'webp' || format === 'avif') && (
                <div className={styles.formRow}>
                  <label className={styles.rowKey} htmlFor="export-quality">
                    Quality:
                  </label>
                  <input
                    id="export-quality"
                    type="range"
                    min={MIN_QUALITY}
                    max={1}
                    step={QUALITY_STEP}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className={styles.slider}
                  />
                  <span className={styles.sliderVal}>{Math.round(quality * 100)}</span>
                </div>
              )}
              {canP3 && (
                <div className={styles.formRow}>
                  <span className={styles.rowKey}>Color Space:</span>
                  <select
                    className={styles.sel}
                    value={colorSpace}
                    onChange={(e) => setColorSpace(e.target.value as 'srgb' | 'display-p3')}
                  >
                    <option value="srgb">sRGB</option>
                    <option value="display-p3">Display P3</option>
                  </select>
                </div>
              )}
            </SectionWrap>

            {/* Image Sizing */}
            <SectionWrap
              label={SECTION_LABELS.imageSize}
              open={openSections.has('imageSize')}
              onToggle={() => toggleSection('imageSize')}
            >
              <div className={styles.formRow}>
                <label className={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={isLongEdgeLimited}
                    onChange={(e) => setIsLongEdgeLimited(e.target.checked)}
                  />
                  Resize to fit long edge:
                </label>
                {isLongEdgeLimited && (
                  <>
                    <input
                      type="number"
                      className={styles.numBox}
                      min={1}
                      max={imageLongEdge}
                      value={longEdge}
                      onChange={(e) => setLongEdge(clampLongEdge(e.target.value, imageLongEdge))}
                    />
                    <span className={styles.unit}>px</span>
                  </>
                )}
              </div>
            </SectionWrap>

            {/* Output Sharpening */}
            <SectionWrap
              label={SECTION_LABELS.sharpening}
              open={openSections.has('sharpening')}
              onToggle={() => toggleSection('sharpening')}
            >
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Sharpen for:</span>
                {(['None', 'Low', 'Standard', 'High'] as const).map((label, i) => {
                  const val = [0, 0.3, 0.6, 1][i]!;
                  return (
                    <label key={label} className={styles.radioLabel}>
                      <input
                        type="radio"
                        name="export-sharpening"
                        checked={outputSharpening === val}
                        onChange={() => setOutputSharpening(val)}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            </SectionWrap>

            {/* Watermark */}
            <SectionWrap
              label={SECTION_LABELS.watermark}
              open={openSections.has('watermark')}
              onToggle={() => toggleSection('watermark')}
            >
              <div className={styles.formRow}>
                <span className={styles.rowKey}>Text:</span>
                <input
                  type="text"
                  className={styles.textBox}
                  placeholder="Leave blank for none"
                  value={watermarkText}
                  onChange={(e) => setWatermarkText(e.target.value)}
                />
              </div>
              {watermarkText && (
                <>
                  <div className={styles.formRow}>
                    <span className={styles.rowKey}>Position:</span>
                    {(['bottomRight', 'bottomLeft', 'topRight', 'topLeft', 'center'] as const).map(
                      (pos) => (
                        <label key={pos} className={styles.radioLabel}>
                          <input
                            type="radio"
                            name="wm-pos"
                            checked={watermarkPosition === pos}
                            onChange={() => setWatermarkPosition(pos)}
                          />
                          {pos === 'bottomRight'
                            ? 'BR'
                            : pos === 'bottomLeft'
                              ? 'BL'
                              : pos === 'topRight'
                                ? 'TR'
                                : pos === 'topLeft'
                                  ? 'TL'
                                  : 'Ctr'}
                        </label>
                      ),
                    )}
                  </div>
                  <div className={styles.formRow}>
                    <label className={styles.rowKey} htmlFor="wm-opacity">
                      Opacity:
                    </label>
                    <input
                      id="wm-opacity"
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={watermarkOpacity}
                      onChange={(e) => setWatermarkOpacity(Number(e.target.value))}
                      className={styles.slider}
                    />
                    <span className={styles.sliderVal}>{Math.round(watermarkOpacity * 100)}%</span>
                  </div>
                </>
              )}
            </SectionWrap>

            {/* Metadata */}
            <SectionWrap
              label={SECTION_LABELS.metadata}
              open={openSections.has('metadata')}
              onToggle={() => toggleSection('metadata')}
            >
              <div className={styles.formRow}>
                <label className={styles.checkLabel}>
                  <input
                    type="checkbox"
                    checked={exportXmp}
                    onChange={(e) => setExportXmp(e.target.checked)}
                  />
                  Save XMP sidecar (rating, flag, label)
                </label>
              </div>
            </SectionWrap>
          </div>
        </div>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.footer}>
          <button type="button" className={styles.pluginBtn}>
            Plug-in Manager…
          </button>
          <div className={styles.footerRight}>
            <button
              type="button"
              className={styles.secondary}
              onClick={onClose}
              disabled={isExporting}
            >
              Done
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void handleExport()}
              disabled={isExporting}
            >
              {isExporting ? 'Exporting…' : 'Export'}
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={onClose}
              disabled={isExporting}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionWrap({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.section}>
      <button type="button" className={styles.sectionHeader} onClick={onToggle}>
        <span className={styles.sectionChevron}>{open ? '▼' : '▶'}</span>
        {label}
      </button>
      {open && <div className={styles.sectionBody}>{children}</div>}
    </div>
  );
}

function longEdgeOf(size: { width: number; height: number } | null): number {
  return size ? Math.max(size.width, size.height) : 2048;
}

function clampLongEdge(raw: string, max: number): number {
  const value = Math.round(Number(raw));
  if (!Number.isFinite(value)) return 1;
  return Math.min(max, Math.max(1, value));
}
