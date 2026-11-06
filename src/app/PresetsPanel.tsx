/**
 * Presets: apply a built-in or saved look, save the current settings as a user
 * preset, or delete one. Applying a preset sets the adjustment params (geometry
 * is left alone) as one undo step.
 *
 * Built-in looks are drafts pending the owner's taste sign-off. The save flow
 * uses a plain prompt for now; a proper naming dialog is a follow-up.
 */
import { useRef, useState, type ChangeEvent } from 'react';
import type { EditParams } from '@/edits/types';

import styles from '@/app/PresetsPanel.module.css';
import appStyles from '@/app/AppShell.module.css';
import { BUILT_IN_PRESETS, type Preset } from '@/edits/presets';
import { parseLightroomXmp } from '@/edits/lightroomPreset';
import { createDefaultEdits } from '@/edits/ranges';
import { useEditStore } from '@/store/editStore';
import { usePresetStore } from '@/store/presetStore';

const GROUPS_KEY = 'lumina_preset_groups';

function loadGroups(): string[] {
  try {
    const raw = localStorage.getItem(GROUPS_KEY);
    if (raw) return JSON.parse(raw) as string[];
  } catch {
    /* noop */
  }
  return [];
}

function persistGroups(groups: string[]): void {
  try {
    localStorage.setItem(GROUPS_KEY, JSON.stringify(groups));
  } catch {
    /* noop */
  }
}

export function PresetsPanel() {
  const userPresets = usePresetStore((state) => state.userPresets);
  const savePreset = usePresetStore((state) => state.savePreset);
  const deletePreset = usePresetStore((state) => state.deletePreset);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);
  const importInput = useRef<HTMLInputElement>(null);
  const previewSnapshot = useRef<EditParams | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [groups, setGroups] = useState<string[]>(loadGroups);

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
    previewSnapshot.current = null;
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
    if (!name) return;
    savePreset(name, useEditStore.getState().params);
  }

  function handleAddGroup(): void {
    const name = window.prompt('New group name')?.trim();
    if (!name || groups.includes(name)) return;
    const next = [...groups, name].sort();
    setGroups(next);
    persistGroups(next);
  }

  function toggleCollapsed(folder: string): void {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  }

  const allPresets = [...BUILT_IN_PRESETS, ...userPresets];
  const ungrouped = allPresets.filter((p) => !p.folder);
  const grouped = groups.map((g) => ({
    name: g,
    items: allPresets.filter((p) => p.folder === g),
  }));

  function renderPresetItem(preset: Preset) {
    return (
      <li key={preset.id} className={preset.builtIn ? undefined : styles.userRow}>
        <button
          type="button"
          className={styles.preset}
          onClick={() => apply(preset)}
          onMouseEnter={() => previewEnter(preset)}
          onMouseLeave={previewLeave}
        >
          {preset.name}
        </button>
        {!preset.builtIn && (
          <button
            type="button"
            className={styles.delete}
            aria-label={`Delete ${preset.name}`}
            onClick={() => deletePreset(preset.id)}
          >
            ×
          </button>
        )}
      </li>
    );
  }

  return (
    <section
      className={`${appStyles.panelSection} ${styles.fill}`}
      aria-labelledby="presets-heading"
    >
      <div className={appStyles.panelHeadingRow}>
        <h2 id="presets-heading" className={appStyles.panelHeading}>
          Presets
        </h2>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className={appStyles.textButton}
            onClick={handleSave}
            title="Save current settings as a preset"
          >
            Save
          </button>
          <button
            type="button"
            className={appStyles.textButton}
            onClick={() => importInput.current?.click()}
            title="Import Lightroom preset"
          >
            Import
          </button>
          <button
            type="button"
            className={appStyles.textButton}
            onClick={handleAddGroup}
            title="Create a new preset group"
          >
            +
          </button>
        </div>
      </div>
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
          {ungrouped.map(renderPresetItem)}
          {grouped.map(({ name, items }) => (
            <li key={name}>
              <button
                type="button"
                className={styles.folderRow}
                onClick={() => toggleCollapsed(name)}
              >
                <span
                  className={`${styles.folderChevron} ${collapsed.has(name) ? styles.folderChevronClosed : ''}`}
                  aria-hidden="true"
                />
                {name}
              </button>
              <div
                className={`${styles.folderCollapse} ${collapsed.has(name) ? '' : styles.folderCollapseOpen}`}
              >
                <div className={styles.folderCollapseInner}>
                  <ul className={styles.folderItems}>
                    {items.map(renderPresetItem)}
                    {items.length === 0 && (
                      <li className={styles.emptyGroup}>No presets in this group</li>
                    )}
                  </ul>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
