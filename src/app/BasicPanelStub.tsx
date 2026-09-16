/**
 * Placeholder Basic panel for the M0 shell.
 *
 * The sliders are real and fully interactive, but they hold local state only —
 * there is no image or render pipeline yet. M2 replaces this file with a
 * data-driven panel generated from `edits/ranges.ts` and wired to `editStore`.
 */
import { useState } from 'react';
import styles from '@/app/AppShell.module.css';
import { Slider } from '@/ui/Slider';

interface SliderSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}

const signed = (decimals: number) => (value: number) =>
  `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;

const SPECS: readonly SliderSpec[] = [
  { key: 'exposure', label: 'Exposure', min: -5, max: 5, step: 0.05, format: signed(2) },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'whites', label: 'Whites', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'blacks', label: 'Blacks', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'vibrance', label: 'Vibrance', min: -100, max: 100, step: 1, format: signed(0) },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, format: signed(0) },
];

export function BasicPanelStub() {
  const [values, setValues] = useState<Record<string, number>>({});

  return (
    <section className={styles.panelSection} aria-labelledby="basic-panel-heading">
      <h2 id="basic-panel-heading" className={styles.panelHeading}>
        Basic
      </h2>
      <p className={styles.panelNote}>
        Not connected to an image yet — these sliders demonstrate the control only.
      </p>
      {SPECS.map((spec) => (
        <Slider
          key={spec.key}
          label={spec.label}
          value={values[spec.key] ?? 0}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          defaultValue={0}
          format={spec.format}
          onChange={(value) => setValues((prev) => ({ ...prev, [spec.key]: value }))}
        />
      ))}
    </section>
  );
}
