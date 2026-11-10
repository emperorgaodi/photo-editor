/**
 * The Masks panel (M5): create, list, and compose local adjustments.
 * Shows a type toolbar, a mask list with component sub-rows, and adjustment sliders.
 */
import { useEffect, useState } from 'react';

import appStyles from '@/app/AppShell.module.css';
import styles from '@/app/MasksPanel.module.css';
import { ensureAnalysis } from '@/app/analysis';
import { EDIT_GROUPS, EDIT_RANGES } from '@/edits/ranges';
import type { EditKey } from '@/edits/types';
import { makeMaskComponent, type Mask, type MaskComponent } from '@/edits/mask';
import type { Renderer } from '@/engine/renderer';
import { useAnalysisStore } from '@/store/analysisStore';
import { useEditStore } from '@/store/editStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useToolStore } from '@/store/toolStore';
import { Slider } from '@/ui/Slider';

type MaskKind = Mask['kind'];

const KIND_LABEL: Record<MaskKind, string> = {
  subject: 'Subject',
  sky: 'Sky',
  brush: 'Brush',
  linear: 'Gradient',
  radial: 'Radial',
  luminance: 'Luma',
  colorRange: 'Colour',
  depth: 'Depth',
};

const KIND_ICON: Record<MaskKind, string> = {
  subject: '🧍',
  sky: '☁️',
  brush: '🖌',
  linear: '▦',
  radial: '◎',
  luminance: '◑',
  colorRange: '◈',
  depth: '⛰',
};

const CREATE_KINDS: MaskKind[] = [
  'subject',
  'sky',
  'brush',
  'linear',
  'radial',
  'luminance',
  'depth',
  'colorRange',
];

const LOCAL_FIELDS: readonly EditKey[] = [
  'exposure',
  'contrast',
  'highlights',
  'shadows',
  'whites',
  'blacks',
  'texture',
  'clarity',
  'dehaze',
  'saturation',
  'temperature',
  'tint',
];

const FIELD_META = new Map(EDIT_GROUPS.flatMap((g) => g.fields).map((f) => [f.key, f]));

type AddMode = 'add' | 'subtract';

export function MasksPanel({ renderer }: { renderer: Renderer | null }) {
  const locals = useEditStore((s) => s.locals);
  const addLocal = useEditStore((s) => s.addLocal);
  const removeLocal = useEditStore((s) => s.removeLocal);
  const setLocalParam = useEditStore((s) => s.setLocalParam);
  const setLocalRefine = useEditStore((s) => s.setLocalRefine);
  const setLocalMask = useEditStore((s) => s.setLocalMask);
  const toggleLocalInvert = useEditStore((s) => s.toggleLocalInvert);
  const addLocalComponent = useEditStore((s) => s.addLocalComponent);
  const removeLocalComponent = useEditStore((s) => s.removeLocalComponent);
  const commit = useEditStore((s) => s.commit);

  const selectedId = useMaskUiStore((s) => s.selectedId);
  const componentId = useMaskUiStore((s) => s.componentId);
  const select = useMaskUiStore((s) => s.select);
  const selectComponent = useMaskUiStore((s) => s.selectComponent);

  const startMaskColorPick = useToolStore((s) => s.startMaskColorPick);
  const isBrushingMask = useToolStore((s) => s.isBrushingMask);
  const startBrushMask = useToolStore((s) => s.startBrushMask);
  const stopBrushMask = useToolStore((s) => s.stopBrushMask);
  const brushRadius = useToolStore((s) => s.brushRadius);
  const setBrushRadius = useToolStore((s) => s.setBrushRadius);

  const [addingMode, setAddingMode] = useState<AddMode | null>(null);

  const selected = locals.find((l) => l.id === selectedId) ?? null;

  useEffect(() => {
    if (isBrushingMask && selected?.mask.kind !== 'brush') stopBrushMask();
  }, [isBrushingMask, selected, stopBrushMask]);

  useEffect(() => {
    setAddingMode(null);
  }, [selectedId]);

  /** Subject, sky and depth masks need their analysis map; compute (or load) it in the background. */
  function prepareAnalysis(kind: MaskKind) {
    if (renderer && (kind === 'subject' || kind === 'sky' || kind === 'depth'))
      void ensureAnalysis(kind, renderer);
  }

  function createMask(kind: MaskKind) {
    addLocal(kind);
    const created = useEditStore.getState().locals.at(-1);
    if (created) select(created.id);
    prepareAnalysis(kind);
  }

  function pickComponent(kind: MaskKind) {
    if (!selected || !addingMode) return;
    const comp = makeMaskComponent(kind, addingMode);
    prepareAnalysis(kind);
    addLocalComponent(selected.id, comp);
    selectComponent(comp.id);
    setAddingMode(null);
    commit(`Add component: ${KIND_LABEL[kind]}`);
  }

  const editingMask = selected
    ? (componentId && selected.components?.find((c) => c.id === componentId)?.mask) || selected.mask
    : null;
  const editingKind = editingMask?.kind ?? null;
  const analysisKind =
    editingKind === 'subject' || editingKind === 'sky' || editingKind === 'depth'
      ? editingKind
      : null;
  const analysisPending = useAnalysisStore((s) =>
    analysisKind ? !!s.pending[analysisKind] : false,
  );
  const analysisError = useAnalysisStore((s) =>
    analysisKind ? s.errors[analysisKind] : undefined,
  );

  return (
    <section className={appStyles.panelSection} aria-labelledby="masks-heading">
      <h2 id="masks-heading" className={appStyles.panelHeading}>
        Masks
      </h2>

      {/* ── New mask toolbar ── */}
      <div className={styles.createBar} role="group" aria-label="Create new mask">
        {CREATE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className={styles.createBtn}
            onClick={() => createMask(kind)}
            title={`New ${KIND_LABEL[kind]} mask`}
          >
            <span className={styles.createIcon} aria-hidden="true">
              {KIND_ICON[kind]}
            </span>
            {KIND_LABEL[kind]}
          </button>
        ))}
      </div>

      {locals.length === 0 && <p className={styles.noMasks}>No masks yet. Create one above.</p>}

      {/* ── Mask list ── */}
      <div className={styles.list}>
        {locals.map((local, index) => {
          const isSelected = local.id === selectedId;
          const label = local.name ?? `${KIND_LABEL[local.mask.kind]} ${index + 1}`;
          return (
            <div key={local.id}>
              <button
                type="button"
                className={`${styles.maskRow} ${isSelected ? styles.maskRowSelected : ''}`}
                onClick={() => select(isSelected ? null : local.id)}
                aria-pressed={isSelected}
              >
                <span className={styles.maskDot} aria-hidden="true" />
                <span className={styles.maskName}>{label}</span>
                {local.invert && <span className={styles.invertedTag}>inv</span>}
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleLocalInvert(local.id);
                  }}
                  title="Invert mask"
                  aria-label={`Invert ${label}`}
                >
                  ⇄
                </button>
                <button
                  type="button"
                  className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (selectedId === local.id) select(null);
                    removeLocal(local.id);
                  }}
                  title="Delete mask"
                  aria-label={`Delete ${label}`}
                >
                  ✕
                </button>
              </button>

              {/* Component sub-rows */}
              {isSelected && (
                <div className={styles.componentSection}>
                  {local.components?.map((comp: MaskComponent) => {
                    const isCompSelected = componentId === comp.id;
                    return (
                      <button
                        key={comp.id}
                        type="button"
                        className={`${styles.componentRow} ${isCompSelected ? styles.componentRowSelected : ''}`}
                        onClick={() => selectComponent(isCompSelected ? null : comp.id)}
                        aria-pressed={isCompSelected}
                      >
                        <span
                          className={`${styles.componentMode} ${comp.mode === 'add' ? styles.modeAdd : styles.modeSubtract}`}
                        >
                          {comp.mode === 'add' ? 'Add' : 'Sub'}
                        </span>
                        <span
                          className={`${styles.componentName} ${isCompSelected ? styles.componentNameSelected : ''}`}
                        >
                          {KIND_LABEL[comp.mask.kind]}
                        </span>
                        <button
                          type="button"
                          className={`${styles.iconBtn} ${styles.iconBtnDanger}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (componentId === comp.id) selectComponent(null);
                            removeLocalComponent(local.id, comp.id);
                            commit('Remove component');
                          }}
                          aria-label="Remove component"
                        >
                          ✕
                        </button>
                      </button>
                    );
                  })}

                  {addingMode === null ? (
                    <div className={styles.addComponentBar}>
                      <button
                        type="button"
                        className={`${styles.addDashedBtn} ${styles.addBtnAdd}`}
                        onClick={() => setAddingMode('add')}
                      >
                        + Add
                      </button>
                      <button
                        type="button"
                        className={`${styles.addDashedBtn} ${styles.addBtnSubtract}`}
                        onClick={() => setAddingMode('subtract')}
                      >
                        − Subtract
                      </button>
                    </div>
                  ) : (
                    <div className={styles.typePickerWrap}>
                      <p className={styles.typePickerLabel}>
                        {addingMode === 'add' ? 'Add' : 'Subtract'}: pick type
                      </p>
                      <div className={styles.typePickerGrid}>
                        {CREATE_KINDS.map((kind) => (
                          <button
                            key={kind}
                            type="button"
                            className={styles.typeOption}
                            onClick={() => pickComponent(kind)}
                          >
                            {KIND_ICON[kind]} {KIND_LABEL[kind]}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={styles.typeOption}
                          onClick={() => setAddingMode(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Adjustment sliders ── */}
      {selected && (
        <div className={styles.adjustments}>
          {analysisKind && analysisPending && <p className={appStyles.panelNote}>Analysing…</p>}
          {analysisKind && analysisError && (
            <p className={appStyles.panelNote} role="alert">
              {analysisError}
            </p>
          )}
          {(editingMask?.kind === 'luminance' || editingMask?.kind === 'depth') && (
            <>
              <Slider
                label={editingMask.kind === 'depth' ? 'Near' : 'Range low'}
                value={Math.round(editingMask.range[0] * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={editingMask.kind === 'depth' ? 0 : 25}
                onChange={(v) => {
                  setLocalMask(
                    selected.id,
                    {
                      ...editingMask,
                      range: [Math.min(v / 100, editingMask.range[1]), editingMask.range[1]],
                    },
                    componentId,
                  );
                }}
                onCommit={() => commit('Local: Range low')}
                format={(v) => `${v}`}
              />
              <Slider
                label={editingMask.kind === 'depth' ? 'Far' : 'Range high'}
                value={Math.round(editingMask.range[1] * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={editingMask.kind === 'depth' ? 50 : 75}
                onChange={(v) => {
                  setLocalMask(
                    selected.id,
                    {
                      ...editingMask,
                      range: [editingMask.range[0], Math.max(v / 100, editingMask.range[0])],
                    },
                    componentId,
                  );
                }}
                onCommit={() => commit('Local: Range high')}
                format={(v) => `${v}`}
              />
              <Slider
                label="Feather"
                value={Math.round(editingMask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={15}
                onChange={(v) =>
                  setLocalMask(selected.id, { ...editingMask, feather: v / 100 }, componentId)
                }
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {editingKind === 'colorRange' && editingMask?.kind === 'colorRange' && (
            <>
              <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                <button
                  type="button"
                  className={appStyles.textButton}
                  onClick={startMaskColorPick}
                  style={{ flex: 1 }}
                >
                  Pick colour…
                </button>
                <span
                  aria-label="Target colour"
                  style={{
                    width: 28,
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--c-border-strong)',
                    background: `rgb(${([0, 1, 2] as const).map((i) => Math.round(Math.min(1, Math.max(0, editingMask.color[i]!)) ** (1 / 2.2) * 255)).join(',')})`,
                  }}
                />
              </div>
              <Slider
                label="Tolerance"
                value={Math.round(editingMask.tolerance * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={30}
                onChange={(v) =>
                  setLocalMask(selected.id, { ...editingMask, tolerance: v / 100 }, componentId)
                }
                onCommit={() => commit('Local: Tolerance')}
                format={(v) => `${v}`}
              />
              <Slider
                label="Feather"
                value={Math.round(editingMask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={15}
                onChange={(v) =>
                  setLocalMask(selected.id, { ...editingMask, feather: v / 100 }, componentId)
                }
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {editingKind === 'brush' && editingMask?.kind === 'brush' && (
            <>
              <div style={{ display: 'flex', gap: 6, marginBottom: 4 }}>
                <button
                  type="button"
                  className={appStyles.textButton}
                  aria-pressed={isBrushingMask}
                  onClick={() => (isBrushingMask ? stopBrushMask() : startBrushMask())}
                  style={{ flex: 1 }}
                >
                  {isBrushingMask ? 'Painting… (Alt = erase)' : 'Paint'}
                </button>
                <button
                  type="button"
                  className={appStyles.textButton}
                  onClick={() => {
                    if (editingMask.kind !== 'brush') return;
                    setLocalMask(selected.id, { ...editingMask, dabs: [] }, componentId);
                    commit('Clear brush');
                  }}
                >
                  Clear
                </button>
              </div>
              <Slider
                label="Size"
                value={Math.round(brushRadius * 100)}
                min={1}
                max={50}
                step={1}
                defaultValue={5}
                onChange={(v) => setBrushRadius(v / 100)}
                format={(v) => `${v}`}
              />
              <Slider
                label="Feather"
                value={Math.round(editingMask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
                onChange={(v) =>
                  setLocalMask(selected.id, { ...editingMask, feather: v / 100 }, componentId)
                }
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {editingKind === 'radial' && editingMask?.kind === 'radial' && (
            <Slider
              label="Feather"
              value={Math.round(editingMask.feather * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={50}
              onChange={(v) =>
                setLocalMask(selected.id, { ...editingMask, feather: v / 100 }, componentId)
              }
              onCommit={() => commit('Local: Feather')}
              format={(v) => `${v}`}
            />
          )}

          {/* Edge refinement of the whole mask (works for every kind). */}
          <Slider
            label="Mask feather"
            value={Math.round((selected.refine?.feather ?? 0) * 100)}
            min={0}
            max={100}
            step={1}
            defaultValue={0}
            onChange={(v) => setLocalRefine(selected.id, { feather: v / 100 })}
            onCommit={() => commit('Local: Mask feather')}
            format={(v) => `${v}`}
          />
          <Slider
            label="Mask edge"
            value={Math.round((selected.refine?.edge ?? 0) * 100)}
            min={-100}
            max={100}
            step={1}
            defaultValue={0}
            onChange={(v) => setLocalRefine(selected.id, { edge: v / 100 })}
            onCommit={() => commit('Local: Mask edge')}
            format={(v) => `${v > 0 ? '+' : ''}${v}`}
          />

          {LOCAL_FIELDS.map((key) => {
            const range = EDIT_RANGES[key];
            const meta = FIELD_META.get(key);
            return (
              <Slider
                key={key}
                label={meta?.label ?? key}
                value={selected.params[key] ?? 0}
                min={range.min}
                max={range.max}
                step={range.step}
                defaultValue={0}
                onChange={(v) => setLocalParam(selected.id, key, v)}
                onCommit={() => commit(`Local: ${meta?.label ?? key}`)}
                format={meta?.format}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
