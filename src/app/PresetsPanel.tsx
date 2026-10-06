/**
 * Presets: apply a built-in or saved look, save the current settings as a user
 * preset, or delete one. Applying a preset sets the adjustment params (geometry
 * is left alone) as one undo step.
 *
 * Built-in looks are drafts pending the owner's taste sign-off. The save flow
 * uses a plain prompt for now; a proper naming dialog is a follow-up.
 */
import { useRef, type ChangeEvent } from 'react';
import type { EditParams } from '@/edits/types';

import styles from '@/app/PresetsPanel.module.css';
import appStyles from '@/app/AppShell.module.css';
import { BUILT_IN_PRESETS, type Preset } from '@/edits/presets';
import { parseLightroomXmp } from '@/edits/lightroomPreset';
import { createDefaultEdits } from '@/edits/ranges';
import { useEditStore } from '@/store/editStore';
import { usePresetStore } from '@/store/presetStore';

export function PresetsPanel() {
  const userPresets = usePresetStore((state) => state.userPresets);
  const savePreset = usePresetStore((state) => state.savePreset);
  const deletePreset = usePresetStore((state) => state.deletePreset);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);
  const importInput = useRef<HTMLInputElement>(null);
  const previewSnapshot = useRef<EditParams | null>(null);

  async function handleImport(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = '';
    for (const file of files) {
      try {
        const { name, params } = parseLightroomXmp(await file.text());
        savePreset(name, { ...createDefaultEdits(false), ...params });
      } catch {
        // Skip a preset that won't parse; keep importing the rest.
      }
    }
  }

  function apply(preset: Preset): void {
    previewSnapshot.current = null; // commit absorbs preview, no need to restore
    setParams(preset.params);
    commit(`Preset: ${preset.name}`);
  }

  function previewEnter(preset: Preset): void {
    if (!previewSnapshot.current) {
      previewSnapshot.current = { ...useEditStore.getState().params };
    }
    setParams(preset.params);
  }

  function previewLeave(): void {
    const saved = previewSnapshot.current;
    if (!saved) return;
    previewSnapshot.current = null;
    setParams(saved);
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
      <button
        type="button"
        className={appStyles.textButton}
        onClick={() => importInput.current?.click()}
      >
        Import Lightroom…
      </button>
      <input
        ref={importInput}
        type="file"
        accept=".xmp,.lrtemplate"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => void handleImport(event)}
      />
      <div className={styles.listWrap}>
        <ul className={styles.list}>
          {BUILT_IN_PRESETS.map((preset) => (
            <li key={preset.id}>
              <button
                type="button"
                className={styles.preset}
                onClick={() => apply(preset)}
                onMouseEnter={() => previewEnter(preset)}
                onMouseLeave={previewLeave}
              >
                {preset.name}
              </button>
            </li>
          ))}
          {userPresets.map((preset) => (
            <li key={preset.id} className={styles.userRow}>
              <button
                type="button"
                className={styles.preset}
                onClick={() => apply(preset)}
                onMouseEnter={() => previewEnter(preset)}
                onMouseLeave={previewLeave}
              >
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
      </div>
    </section>
  );
}
