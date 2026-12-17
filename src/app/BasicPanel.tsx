/**
 * The Basic adjustments panel: white balance, tone and presence.
 *
 * Fully data-driven — one `Slider` per entry in `EDIT_GROUPS`, wired to
 * `editStore`. Adding a field is a row in `edits/ranges.ts`, never a new
 * component here (ARCHITECTURE §6).
 */
import { pasteSettingsToSelection } from '@/app/editPersistence';
import type { EditKey } from '@/edits/types';
import { useEffect, useRef, useState } from 'react';
import styles from '@/app/AppShell.module.css';
import { WhiteBalanceControls } from '@/app/WhiteBalanceControls';
import { autoGrade } from '@/ai/autoGrade';
import { describeEdit, getApiKey, NlEditError, setApiKey } from '@/ai/nlEditAssistant';
import { BubbleSection } from '@/ui/BubbleSection';
import { suggestExposure } from '@/edits/autoTone';
import { EDIT_GROUPS, EDIT_RANGES } from '@/edits/ranges';
import type { Renderer } from '@/engine/renderer';
import { parseDcp } from '@/io/dcpProfile';
import { useEditStore } from '@/store/editStore';
import { usePhotoStore } from '@/store/photoStore';
import { Slider } from '@/ui/Slider';

export interface BasicPanelProps {
  /** Passed through to the white-balance Auto preset (samples the image). */
  renderer: Renderer | null;
  /** If set, only render groups whose id is in this list. Renders all when omitted. */
  include?: readonly string[];
}

export function BasicPanel({ renderer, include }: BasicPanelProps) {
  const params = useEditStore((state) => state.params);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const resetAll = useEditStore((state) => state.resetAll);
  const resetGroup = useEditStore((state) => state.resetGroup);
  const clipboard = useEditStore((state) => state.clipboard);
  const copySettings = useEditStore((state) => state.copySettings);

  return (
    <>
      {EDIT_GROUPS.filter((g) => !include || include.includes(g.id)).map((group) => (
        <section
          key={group.id}
          className={styles.panelSection}
          aria-labelledby={`${group.id}-heading`}
        >
          <div className={styles.panelHeadingRow}>
            <h2 id={`${group.id}-heading`} className={styles.panelHeading}>
              {group.label}
            </h2>
            <button
              type="button"
              className={styles.resetGroupButton}
              onClick={() => resetGroup(group.fields.map((f) => f.key))}
              title={`Reset ${group.label}`}
            >
              Reset
            </button>
          </div>
          {group.id === 'whiteBalance' ? (
            <WhiteBalanceControls fields={group.fields} renderer={renderer} />
          ) : group.id === 'demosaicQual' ? (
            <select
              className={styles.select}
              value={params.demosaicQual}
              onChange={(e) => {
                setParam('demosaicQual', Number(e.target.value));
                commit('Demosaic algorithm', 'demosaicQual');
              }}
              aria-label="Demosaic algorithm"
            >
              <option value={0}>Linear (fast)</option>
              <option value={3}>AHD (default)</option>
              <option value={11}>DHT (high quality)</option>
              <option value={12}>AAHD (best)</option>
            </select>
          ) : group.id === 'gradingModel' ? (
            <select
              className={styles.select}
              value={params.gradingModel}
              onChange={(e) => {
                setParam('gradingModel', Number(e.target.value));
                commit('Grading model', 'gradingModel');
              }}
              aria-label="Grading model"
            >
              <option value={0}>Perceptual</option>
              <option value={1}>Classic</option>
              <option value={2}>Light</option>
            </select>
          ) : (
            group.fields.map((field) => {
              const range = EDIT_RANGES[field.key];
              return (
                <Slider
                  key={field.key}
                  label={field.label}
                  value={params[field.key]}
                  min={range.min}
                  max={range.max}
                  step={range.step}
                  defaultValue={range.default}
                  format={field.format}
                  onChange={(value) => setParam(field.key, value)}
                  onCommit={(value) => commit(`${field.label} ${field.format(value)}`, field.key)}
                />
              );
            })
          )}
        </section>
      ))}
      {include?.includes('presence') && (
        <div className={styles.editActions}>
          <button
            type="button"
            className={styles.aiButton}
            onClick={copySettings}
            title="Copy settings (Ctrl+Shift+C)"
          >
            Copy
          </button>
          <button
            type="button"
            className={styles.aiButton}
            onClick={() => void pasteSettingsToSelection()}
            disabled={!clipboard}
            title="Paste settings onto this photo and any selected filmstrip photos (Ctrl+Shift+V)"
          >
            Paste
          </button>
          <button
            type="button"
            className={styles.aiButton}
            onClick={resetAll}
            title="Reset every adjustment on this photo"
          >
            Reset all
          </button>
        </div>
      )}
    </>
  );
}

/** AI features panel: auto grade + natural-language edit assistant. */
export function AiPanel({ renderer }: { renderer: Renderer | null }) {
  const params = useEditStore((state) => state.params);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);

  const [nlPrompt, setNlPrompt] = useState('');
  const [nlError, setNlError] = useState<string | null>(null);
  const [nlBusy, setNlBusy] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(() => getApiKey() !== null);
  const apiKeyInputRef = useRef<HTMLInputElement>(null);

  async function handleNlEdit(): Promise<void> {
    if (!nlPrompt.trim()) return;
    setNlBusy(true);
    setNlError(null);
    try {
      const diff = await describeEdit(nlPrompt, params);
      if (Object.keys(diff).length > 0) {
        setParams(diff);
        commit(`AI: ${nlPrompt.slice(0, 60)}`);
        setNlPrompt('');
      }
    } catch (err) {
      setNlError(err instanceof NlEditError ? err.message : 'Unexpected error');
    } finally {
      setNlBusy(false);
    }
  }

  function handleApiKeySubmit(): void {
    const key = apiKeyInputRef.current?.value.trim() ?? '';
    if (key) {
      setApiKey(key);
      setHasApiKey(true);
    }
  }

  async function handleAutoGrade(): Promise<void> {
    if (!renderer) return;
    const sample = renderer.readHistogramSample();
    if (!sample) return;
    const diff = await autoGrade(sample, params);
    if (Object.keys(diff).length > 0) {
      setParams(diff);
      commit('Auto grade');
    }
  }

  // Develop menu → Auto Settings runs the same Auto grade as the button.
  useEffect(() => {
    const run = () => void handleAutoGrade();
    document.addEventListener('lumina:autoSettings', run);
    return () => document.removeEventListener('lumina:autoSettings', run);
  });

  function autoTone(): void {
    if (!renderer) return;
    const sample = renderer.readHistogramSample();
    if (!sample) return;
    setParams({ exposure: suggestExposure(sample) });
    commit('Auto tone');
  }

  return (
    <BubbleSection id="ai" label="AI Tools" canDisable={false}>
      <div className={styles.aiActions}>
        <button
          type="button"
          className={styles.aiButton}
          onClick={autoTone}
          disabled={!renderer}
          title="Set exposure to target 18% mean luminance"
        >
          Auto tone
        </button>
        <button
          type="button"
          className={styles.aiButton}
          onClick={() => void handleAutoGrade()}
          disabled={!renderer}
          title="Apply a balanced starting grade (AI if key set, histogram fallback)"
        >
          Auto grade
        </button>
      </div>
      {hasApiKey ? (
        <div className={styles.aiPromptRow}>
          <input
            type="text"
            className={styles.nlInput}
            placeholder="Describe the look…"
            value={nlPrompt}
            disabled={nlBusy}
            onChange={(e) => setNlPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleNlEdit();
            }}
            aria-label="Describe the edit"
          />
          <button
            type="button"
            className={styles.aiButton}
            onClick={() => void handleNlEdit()}
            disabled={nlBusy || !nlPrompt.trim()}
          >
            {nlBusy ? 'Thinking…' : 'Apply'}
          </button>
        </div>
      ) : (
        <div className={styles.aiPromptRow}>
          <input
            ref={apiKeyInputRef}
            type="password"
            className={styles.nlInput}
            placeholder="Paste Anthropic API key"
            aria-label="Anthropic API key"
          />
          <button type="button" className={styles.aiButton} onClick={handleApiKeySubmit}>
            Save key
          </button>
        </div>
      )}
      {nlError && <p className={styles.nlError}>{nlError}</p>}
    </BubbleSection>
  );
}

/** Color / B&W treatment toggle, mirroring Lightroom's treatment control. */
export function TreatmentToggle() {
  const bwAmount = useEditStore((state) => state.params.bwAmount);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const isBw = bwAmount > 0.5;
  return (
    <div className={styles.treatmentToggle}>
      <button
        type="button"
        className={`${styles.treatmentBtn} ${!isBw ? styles.treatmentBtnOn : ''}`}
        onClick={() => {
          setParam('bwAmount', 0);
          commit('Treatment: Color', 'bwAmount');
        }}
      >
        Color
      </button>
      <button
        type="button"
        className={`${styles.treatmentBtn} ${isBw ? styles.treatmentBtnOn : ''}`}
        onClick={() => {
          setParam('bwAmount', 1);
          commit('Treatment: B&W', 'bwAmount');
        }}
      >
        B&amp;W
      </button>
    </div>
  );
}

export function DcpProfilePicker() {
  const dcpMatrix = usePhotoStore((state) => state.dcpMatrix);
  const setDcpMatrix = usePhotoStore((state) => state.setDcpMatrix);
  const inputRef = useRef<HTMLInputElement>(null);

  async function handleFile(file: File) {
    try {
      const buffer = await file.arrayBuffer();
      const { forwardMatrix } = parseDcp(buffer);
      setDcpMatrix(forwardMatrix);
    } catch {
      // Silently ignore invalid DCP files — user will see no change.
    }
  }

  return (
    <section className={styles.panelSection}>
      <div className={styles.panelHeadingRow}>
        <h2 className={styles.panelHeading}>Camera profile</h2>
        {dcpMatrix && (
          <button
            type="button"
            className={styles.resetGroupButton}
            onClick={() => setDcpMatrix(null)}
          >
            Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept=".dcp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
          e.target.value = '';
        }}
      />
      <button type="button" className={styles.textButton} onClick={() => inputRef.current?.click()}>
        {dcpMatrix ? 'Replace .dcp profile' : 'Load .dcp profile'}
      </button>
    </section>
  );
}

const HSL_BANDS = [
  'Red',
  'Orange',
  'Yellow',
  'Green',
  'Aqua',
  'Blue',
  'Purple',
  'Magenta',
] as const;
type HslBand = (typeof HSL_BANDS)[number];

const BAND_COLOURS: Record<HslBand, string> = {
  Red: '#e04040',
  Orange: '#e87830',
  Yellow: '#d4c020',
  Green: '#38a840',
  Aqua: '#20b8c8',
  Blue: '#3060e0',
  Purple: '#8840c0',
  Magenta: '#c030a0',
};

export function HslColorPanel() {
  const params = useEditStore((state) => state.params);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const [selected, setSelected] = useState<HslBand | 'all'>('all');
  const visibleBands = selected === 'all' ? HSL_BANDS : [selected];

  return (
    <>
      <div className={styles.colourCircles}>
        {HSL_BANDS.map((band) => (
          <button
            key={band}
            type="button"
            title={band}
            className={`${styles.colourCircle} ${selected === band ? styles.colourCircleActive : ''}`}
            style={{ background: BAND_COLOURS[band] }}
            onClick={() => setSelected(selected === band ? 'all' : band)}
          />
        ))}
        <button
          type="button"
          title="All colours"
          className={`${styles.colourCircle} ${selected === 'all' ? styles.colourCircleActive : ''}`}
          style={{ background: 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' }}
          onClick={() => setSelected('all')}
        />
      </div>
      {visibleBands.map((band: HslBand) => (
        <section key={band} className={styles.panelSection}>
          <div className={styles.groupLabel}>{band}</div>
          {(['Hue', 'Sat', 'Lum'] as const).map((ch) => {
            const key = `hsl${ch}${band}` as EditKey;
            const range = EDIT_RANGES[key];
            return (
              <Slider
                key={ch}
                label={ch}
                value={params[key] as number}
                defaultValue={range.default}
                min={range.min}
                max={range.max}
                step={range.step}
                onChange={(v) => setParam(key, v)}
                onCommit={() => commit(`HSL ${band} ${ch}`, key)}
              />
            );
          })}
        </section>
      ))}
    </>
  );
}
