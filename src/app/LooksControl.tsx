/**
 * Look selector (final tone map): a segmented control choosing Original or AgX,
 * plus a 3D `.cube` LUT loader. `look` is a numeric EditParams scalar (undoable,
 * persisted); the LUT is session-only (see lutStore). Draft UI/copy pending owner
 * taste.
 */
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import styles from '@/app/AppShell.module.css';
import { CubeLutError, parseCubeLut } from '@/edits/cubeLut';
import { LOOK_OPTIONS } from '@/edits/looks';
import { useEditStore } from '@/store/editStore';
import { useLutStore } from '@/store/lutStore';

export function LooksControl() {
  const look = useEditStore((state) => state.params.look);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const lutName = useLutStore((state) => state.name);
  const setLut = useLutStore((state) => state.setLut);
  const clearLut = useLutStore((state) => state.clear);

  const fileRef = useRef<HTMLInputElement>(null);
  const [lutError, setLutError] = useState<string | null>(null);

  const select = (value: number, label: string) => {
    if (value === look) return;
    setParam('look', value);
    commit(`Look: ${label}`);
  };

  async function handleLutFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    try {
      const cube = parseCubeLut(await file.text());
      setLut(file.name, cube);
      setLutError(null);
    } catch (error) {
      setLutError(error instanceof CubeLutError ? error.message : 'Could not read that LUT.');
    }
  }

  return (
    <section className={styles.panelSection} aria-labelledby="look-heading">
      <h2 id="look-heading" className={styles.panelHeading}>
        Look
      </h2>
      <div className={styles.geoRow} role="group" aria-labelledby="look-heading">
        {LOOK_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={styles.geoButton}
            aria-pressed={option.value === look}
            onClick={() => select(option.value, option.label)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className={styles.geoRow}>
        <button type="button" className={styles.geoButton} onClick={() => fileRef.current?.click()}>
          Load LUT…
        </button>
        {lutName && (
          <button type="button" className={styles.geoButton} onClick={() => clearLut()}>
            Remove
          </button>
        )}
      </div>
      {lutName && <p className={styles.panelNote}>LUT: {lutName}</p>}
      {lutError && <p className={styles.panelNote}>{lutError}</p>}
      <input ref={fileRef} type="file" accept=".cube" hidden onChange={handleLutFile} />
    </section>
  );
}
