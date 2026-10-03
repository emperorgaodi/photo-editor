/**
 * The Basic adjustments panel: white balance, tone and presence.
 *
 * Fully data-driven — one `Slider` per entry in `EDIT_GROUPS`, wired to
 * `editStore`. Adding a field is a row in `edits/ranges.ts`, never a new
 * component here (ARCHITECTURE §6).
 */
import styles from '@/app/AppShell.module.css';
import { WhiteBalanceControls } from '@/app/WhiteBalanceControls';
import { suggestExposure } from '@/edits/autoTone';
import { EDIT_GROUPS, EDIT_RANGES } from '@/edits/ranges';
import type { Renderer } from '@/engine/renderer';
import { useEditStore } from '@/store/editStore';
import { Slider } from '@/ui/Slider';

export interface BasicPanelProps {
  /** Passed through to the white-balance Auto preset (samples the image). */
  renderer: Renderer | null;
}

export function BasicPanel({ renderer }: BasicPanelProps) {
  const params = useEditStore((state) => state.params);
  const setParam = useEditStore((state) => state.setParam);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);
  const resetAll = useEditStore((state) => state.resetAll);
  const resetGroup = useEditStore((state) => state.resetGroup);

  function autoTone(): void {
    if (!renderer) return;
    // Sample with no edits so the result is absolute, not incremental.
    const sample = renderer.readHistogramSample();
    if (!sample) return;
    const exposure = suggestExposure(sample);
    setParams({ exposure });
    commit('Auto tone');
  }

  return (
    <>
      {EDIT_GROUPS.map((group) => (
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
      <section className={styles.panelSection}>
        <button
          type="button"
          className={styles.textButton}
          onClick={autoTone}
          disabled={!renderer}
          title="Set exposure to target 18% mean luminance"
        >
          Auto tone
        </button>
        <button type="button" className={styles.textButton} onClick={resetAll}>
          Reset all
        </button>
      </section>
    </>
  );
}
