/**
 * Red-eye correction panel (#75): place circular spots over red eyes. The spot
 * is placed by clicking on the canvas while in red-eye mode (R key).
 */
import { useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';
import { Slider } from '@/ui/Slider';

export function RedEyePanel() {
  const redEye = useEditStore((state) => state.redEye);
  const updateRedEye = useEditStore((state) => state.updateRedEye);
  const removeRedEye = useEditStore((state) => state.removeRedEye);
  const commit = useEditStore((state) => state.commit);

  const isRedEyeing = useToolStore((state) => state.isRedEyeing);
  const startRedEye = useToolStore((state) => state.startRedEye);
  const stopRedEye = useToolStore((state) => state.stopRedEye);
  const redEyeRadius = useToolStore((state) => state.redEyeRadius);
  const setRedEyeRadius = useToolStore((state) => state.setRedEyeRadius);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = redEye.find((spot) => spot.id === selectedId) ?? null;

  return (
    <section className={styles.panelSection} aria-labelledby="redeye-heading">
      <h2 id="redeye-heading" className={styles.panelHeading}>
        Red-Eye
      </h2>

      <div className={styles.geoRow} role="group" aria-label="Red-eye mode">
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={isRedEyeing}
          onClick={() => (isRedEyeing ? stopRedEye() : startRedEye())}
          style={{ flex: 1 }}
        >
          {isRedEyeing ? 'Click eyes… (R)' : 'Red-Eye (R)'}
        </button>
      </div>

      <Slider
        label="Radius"
        value={Math.round(redEyeRadius * 1000)}
        defaultValue={50}
        min={5}
        max={200}
        step={1}
        onChange={(v) => setRedEyeRadius(v / 1000)}
      />

      {redEye.length === 0 && <p className={styles.panelNote}>No corrections yet.</p>}

      {redEye.map((spot, index) => (
        <div key={spot.id} className={styles.geoRow}>
          <button
            type="button"
            className={styles.geoButton}
            aria-pressed={spot.id === selectedId}
            onClick={() => setSelectedId(spot.id === selectedId ? null : spot.id)}
            style={{ flex: 1 }}
          >
            Eye {index + 1}
          </button>
          <button
            type="button"
            className={styles.geoButton}
            onClick={() => removeRedEye(spot.id)}
            title="Delete"
            aria-label={`Delete Eye ${index + 1}`}
          >
            ✕
          </button>
        </div>
      ))}

      {selected && (
        <Slider
          label="Darken"
          value={Math.round(selected.darken * 100)}
          defaultValue={100}
          min={0}
          max={100}
          step={1}
          onChange={(v) => updateRedEye(selected.id, { darken: v / 100 })}
          onCommit={() => commit('Red eye darken')}
        />
      )}
    </section>
  );
}
