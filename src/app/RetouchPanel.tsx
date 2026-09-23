/**
 * The Retouch panel (M5): turn on retouch mode, pick heal vs clone and a spot
 * size, then press-drag on the canvas to place spots. Lists the spots with a
 * per-spot feather/opacity and delete. Draft UI/copy pending owner taste sign-off.
 */
import { useState } from 'react';

import styles from '@/app/AppShell.module.css';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';
import { Slider } from '@/ui/Slider';

export function RetouchPanel() {
  const retouch = useEditStore((state) => state.retouch);
  const updateRetouch = useEditStore((state) => state.updateRetouch);
  const removeRetouch = useEditStore((state) => state.removeRetouch);
  const commit = useEditStore((state) => state.commit);

  const isRetouching = useToolStore((state) => state.isRetouching);
  const startRetouch = useToolStore((state) => state.startRetouch);
  const stopRetouch = useToolStore((state) => state.stopRetouch);
  const kind = useToolStore((state) => state.retouchKind);
  const setKind = useToolStore((state) => state.setRetouchKind);
  const radius = useToolStore((state) => state.retouchRadius);
  const setRadius = useToolStore((state) => state.setRetouchRadius);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = retouch.find((spot) => spot.id === selectedId) ?? null;

  return (
    <section className={styles.panelSection} aria-labelledby="retouch-heading">
      <h2 id="retouch-heading" className={styles.panelHeading}>
        Retouch
      </h2>

      <div className={styles.geoRow} role="group" aria-label="Retouch mode">
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={isRetouching}
          onClick={() => (isRetouching ? stopRetouch() : startRetouch())}
          style={{ flex: 1 }}
        >
          {isRetouching ? 'Retouching… (H)' : 'Retouch (H)'}
        </button>
      </div>

      <div className={styles.geoRow} role="group" aria-label="Spot type">
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={kind === 'heal'}
          onClick={() => setKind('heal')}
          style={{ flex: 1 }}
        >
          Heal
        </button>
        <button
          type="button"
          className={styles.geoButton}
          aria-pressed={kind === 'clone'}
          onClick={() => setKind('clone')}
          style={{ flex: 1 }}
        >
          Clone
        </button>
      </div>

      <Slider
        label="Size"
        value={Math.round(radius * 100)}
        min={1}
        max={50}
        step={1}
        defaultValue={5}
        onChange={(v) => setRadius(v / 100)}
        format={(v) => `${v}`}
      />

      {isRetouching && (
        <p className={styles.panelNote}>Press on a spot, drag to a clean area to sample from.</p>
      )}
      {retouch.length === 0 && <p className={styles.panelNote}>No retouch spots yet.</p>}

      {retouch.map((spot, index) => {
        const label = `${spot.kind === 'heal' ? 'Heal' : 'Clone'} ${index + 1}`;
        const isSelected = spot.id === selectedId;
        return (
          <div key={spot.id} className={styles.geoRow}>
            <button
              type="button"
              className={styles.geoButton}
              aria-pressed={isSelected}
              onClick={() => setSelectedId(isSelected ? null : spot.id)}
              style={{ flex: 1 }}
            >
              {label}
            </button>
            <button
              type="button"
              className={styles.geoButton}
              onClick={() => {
                if (selectedId === spot.id) setSelectedId(null);
                removeRetouch(spot.id);
              }}
              title="Delete spot"
              aria-label={`Delete ${label}`}
            >
              ✕
            </button>
          </div>
        );
      })}

      {selected && (
        <div aria-label="Selected spot settings">
          <Slider
            label="Feather"
            value={Math.round(selected.feather * 100)}
            min={0}
            max={100}
            step={1}
            defaultValue={50}
            onChange={(v) => updateRetouch(selected.id, { feather: v / 100 })}
            onCommit={() => commit('Retouch feather')}
            format={(v) => `${v}`}
          />
          <Slider
            label="Opacity"
            value={Math.round(selected.opacity * 100)}
            min={0}
            max={100}
            step={1}
            defaultValue={100}
            onChange={(v) => updateRetouch(selected.id, { opacity: v / 100 })}
            onCommit={() => commit('Retouch opacity')}
            format={(v) => `${v}`}
          />
        </div>
      )}
    </section>
  );
}
