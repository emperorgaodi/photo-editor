/**
 * The Masks panel (M5): create linear/radial local adjustments, list them, select
 * one to edit its sliders, invert or delete it. The on-canvas handles live in
 * `MaskOverlay`. Draft UI/copy pending owner taste sign-off.
 */
import { useEffect } from 'react';

import styles from '@/app/AppShell.module.css';
import { EDIT_GROUPS, EDIT_RANGES } from '@/edits/ranges';
import type { EditKey } from '@/edits/types';
import { useEditStore } from '@/store/editStore';
import { useMaskUiStore } from '@/store/maskUiStore';
import { useToolStore } from '@/store/toolStore';
import type { Mask } from '@/edits/mask';
import { Slider } from '@/ui/Slider';

type MaskKind = Mask['kind'];

/** Approx linear-RGB → sRGB hex for a swatch preview. */
function swatchColor([r, g, b]: [number, number, number]): string {
  const to = (c: number) => Math.round(Math.min(1, Math.max(0, c)) ** (1 / 2.2) * 255);
  return `rgb(${to(r)}, ${to(g)}, ${to(b)})`;
}

/** Label + readout formatter for each field, reused from the global panel metadata. */
const FIELD_META = new Map(EDIT_GROUPS.flatMap((group) => group.fields).map((f) => [f.key, f]));

/** The subset of adjustments a local adjustment exposes (Lightroom-like). */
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

export function MasksPanel() {
  const locals = useEditStore((state) => state.locals);
  const addLocal = useEditStore((state) => state.addLocal);
  const removeLocal = useEditStore((state) => state.removeLocal);
  const setLocalParam = useEditStore((state) => state.setLocalParam);
  const setLocalMask = useEditStore((state) => state.setLocalMask);
  const toggleLocalInvert = useEditStore((state) => state.toggleLocalInvert);
  const commit = useEditStore((state) => state.commit);
  const selectedId = useMaskUiStore((state) => state.selectedId);
  const select = useMaskUiStore((state) => state.select);

  const startMaskColorPick = useToolStore((state) => state.startMaskColorPick);
  const isBrushingMask = useToolStore((state) => state.isBrushingMask);
  const startBrushMask = useToolStore((state) => state.startBrushMask);
  const stopBrushMask = useToolStore((state) => state.stopBrushMask);
  const brushRadius = useToolStore((state) => state.brushRadius);
  const setBrushRadius = useToolStore((state) => state.setBrushRadius);

  const add = (kind: MaskKind) => {
    addLocal(kind);
    const created = useEditStore.getState().locals.at(-1);
    if (created) select(created.id);
  };

  const maskLabel = (kind: MaskKind) =>
    kind === 'linear'
      ? 'Gradient'
      : kind === 'radial'
        ? 'Radial'
        : kind === 'luminance'
          ? 'Luminance'
          : kind === 'brush'
            ? 'Brush'
            : kind === 'subject'
              ? 'Subject'
              : kind === 'sky'
                ? 'Sky'
                : 'Colour';

  const selected = locals.find((local) => local.id === selectedId) ?? null;

  // Painting only makes sense for a selected brush mask; leave the mode otherwise.
  useEffect(() => {
    if (isBrushingMask && selected?.mask.kind !== 'brush') stopBrushMask();
  }, [isBrushingMask, selected, stopBrushMask]);

  return (
    <section className={styles.panelSection} aria-labelledby="masks-heading">
      <h2 id="masks-heading" className={styles.panelHeading}>
        Masks
      </h2>
      <div className={styles.geoRow} role="group" aria-label="Add mask">
        <button type="button" className={styles.geoButton} onClick={() => add('linear')}>
          + Gradient
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('radial')}>
          + Radial
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('luminance')}>
          + Luminance
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('colorRange')}>
          + Colour
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('brush')}>
          + Brush
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('subject')}>
          + Subject
        </button>
        <button type="button" className={styles.geoButton} onClick={() => add('sky')}>
          + Sky
        </button>
        <button type="button" className={styles.geoButton} disabled title="Requires depth data">
          + Depth
        </button>
      </div>

      {locals.length === 0 && <p className={styles.panelNote}>No masks yet.</p>}

      {locals.map((local, index) => {
        const label = `${maskLabel(local.mask.kind)} ${index + 1}`;
        const isSelected = local.id === selectedId;
        return (
          <div key={local.id} className={styles.geoRow}>
            <button
              type="button"
              className={styles.geoButton}
              aria-pressed={isSelected}
              onClick={() => select(isSelected ? null : local.id)}
              style={{ flex: 1 }}
            >
              {label}
              {local.invert ? ' (inv)' : ''}
            </button>
            <button
              type="button"
              className={styles.geoButton}
              onClick={() => toggleLocalInvert(local.id)}
              title="Invert mask"
              aria-label={`Invert ${label}`}
            >
              ⇄
            </button>
            <button
              type="button"
              className={styles.geoButton}
              onClick={() => {
                if (selectedId === local.id) select(null);
                removeLocal(local.id);
              }}
              title="Delete mask"
              aria-label={`Delete ${label}`}
            >
              ✕
            </button>
          </div>
        );
      })}

      {selected && (
        <div aria-label="Selected mask adjustments">
          {selected.mask.kind === 'luminance' && (
            <>
              <Slider
                label="Range low"
                value={Math.round(selected.mask.range[0] * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={25}
                onChange={(v) => {
                  if (selected.mask.kind !== 'luminance') return;
                  const lo = Math.min(v / 100, selected.mask.range[1]);
                  setLocalMask(selected.id, {
                    ...selected.mask,
                    range: [lo, selected.mask.range[1]],
                  });
                }}
                onCommit={() => commit('Local: Range low')}
                format={(v) => `${v}`}
              />
              <Slider
                label="Range high"
                value={Math.round(selected.mask.range[1] * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={75}
                onChange={(v) => {
                  if (selected.mask.kind !== 'luminance') return;
                  const hi = Math.max(v / 100, selected.mask.range[0]);
                  setLocalMask(selected.id, {
                    ...selected.mask,
                    range: [selected.mask.range[0], hi],
                  });
                }}
                onCommit={() => commit('Local: Range high')}
                format={(v) => `${v}`}
              />
              <Slider
                label="Feather"
                value={Math.round(selected.mask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={15}
                onChange={(v) => {
                  if (selected.mask.kind === 'luminance') {
                    setLocalMask(selected.id, { ...selected.mask, feather: v / 100 });
                  }
                }}
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {selected.mask.kind === 'colorRange' && (
            <>
              <div className={styles.geoRow}>
                <button
                  type="button"
                  className={styles.geoButton}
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
                    background: swatchColor(selected.mask.color),
                  }}
                />
              </div>
              <Slider
                label="Tolerance"
                value={Math.round(selected.mask.tolerance * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={30}
                onChange={(v) => {
                  if (selected.mask.kind === 'colorRange') {
                    setLocalMask(selected.id, { ...selected.mask, tolerance: v / 100 });
                  }
                }}
                onCommit={() => commit('Local: Tolerance')}
                format={(v) => `${v}`}
              />
              <Slider
                label="Feather"
                value={Math.round(selected.mask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={15}
                onChange={(v) => {
                  if (selected.mask.kind === 'colorRange') {
                    setLocalMask(selected.id, { ...selected.mask, feather: v / 100 });
                  }
                }}
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {selected.mask.kind === 'brush' && (
            <>
              <div className={styles.geoRow}>
                <button
                  type="button"
                  className={styles.geoButton}
                  aria-pressed={isBrushingMask}
                  onClick={() => (isBrushingMask ? stopBrushMask() : startBrushMask())}
                  style={{ flex: 1 }}
                >
                  {isBrushingMask ? 'Painting… (Alt = erase)' : 'Paint'}
                </button>
                <button
                  type="button"
                  className={styles.geoButton}
                  onClick={() => {
                    if (selected.mask.kind !== 'brush') return;
                    setLocalMask(selected.id, { ...selected.mask, dabs: [] });
                    commit('Clear brush');
                  }}
                  title="Clear painted area"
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
                value={Math.round(selected.mask.feather * 100)}
                min={0}
                max={100}
                step={1}
                defaultValue={50}
                onChange={(v) => {
                  if (selected.mask.kind === 'brush') {
                    setLocalMask(selected.id, { ...selected.mask, feather: v / 100 });
                  }
                }}
                onCommit={() => commit('Local: Feather')}
                format={(v) => `${v}`}
              />
            </>
          )}
          {selected.mask.kind === 'radial' && (
            <Slider
              label="Feather"
              value={Math.round(selected.mask.feather * 100)}
              min={0}
              max={100}
              step={1}
              defaultValue={50}
              onChange={(v) => {
                if (selected.mask.kind === 'radial') {
                  setLocalMask(selected.id, { ...selected.mask, feather: v / 100 });
                }
              }}
              onCommit={() => commit('Local: Feather')}
              format={(v) => `${v}`}
            />
          )}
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
