/**
 * Presets: apply a built-in or saved look, save the current settings as a user
 * preset, or delete one. Applying a preset sets the adjustment params (geometry
 * is left alone) as one undo step.
 *
 * Built-in looks are drafts pending the owner's taste sign-off. The save flow
 * uses a plain prompt for now; a proper naming dialog is a follow-up.
 */
import styles from '@/app/PresetsPanel.module.css';
import appStyles from '@/app/AppShell.module.css';
import { BUILT_IN_PRESETS, type Preset } from '@/edits/presets';
import { useEditStore } from '@/store/editStore';
import { usePresetStore } from '@/store/presetStore';

export function PresetsPanel() {
  const userPresets = usePresetStore((state) => state.userPresets);
  const savePreset = usePresetStore((state) => state.savePreset);
  const deletePreset = usePresetStore((state) => state.deletePreset);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);

  function apply(preset: Preset): void {
    setParams(preset.params);
    commit(`Preset: ${preset.name}`);
  }

  function handleSave(): void {
    const name = window.prompt('Preset name')?.trim();
    if (name) savePreset(name, useEditStore.getState().params);
  }

  return (
    <section className={appStyles.panelSection} aria-labelledby="presets-heading">
      <h2 id="presets-heading" className={appStyles.panelHeading}>
        Presets
      </h2>
      <button type="button" className={appStyles.textButton} onClick={handleSave}>
        Save current…
      </button>
      <ul className={styles.list}>
        {BUILT_IN_PRESETS.map((preset) => (
          <li key={preset.id}>
            <button type="button" className={styles.preset} onClick={() => apply(preset)}>
              {preset.name}
            </button>
          </li>
        ))}
        {userPresets.map((preset) => (
          <li key={preset.id} className={styles.userRow}>
            <button type="button" className={styles.preset} onClick={() => apply(preset)}>
              {preset.name}
            </button>
            <button
              type="button"
              className={styles.delete}
              aria-label={`Delete ${preset.name}`}
              onClick={() => deletePreset(preset.id)}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
