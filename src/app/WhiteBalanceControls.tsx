/**
 * White-balance section of the Basic panel: a presets menu, an eyedropper that
 * samples a neutral off the canvas, and the temperature/tint sliders.
 *
 * The eyedropper only flips a flag in `toolStore`; the actual sampling happens in
 * `Viewport`, which owns the canvas, the view transform and the renderer.
 */
import styles from '@/app/AppShell.module.css';
import type { EditFieldMeta } from '@/edits/ranges';
import { EDIT_RANGES } from '@/edits/ranges';
import {
  neutralizingWhiteBalance,
  WHITE_BALANCE_PRESET_NAMES,
  WHITE_BALANCE_PRESETS,
} from '@/edits/whiteBalance';
import { srgbToLinear } from '@/engine/colorMath';
import type { Renderer } from '@/engine/renderer';
import type { EditParams } from '@/edits/types';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';
import { Slider } from '@/ui/Slider';

const AUTO = 'Auto';

export interface WhiteBalanceControlsProps {
  /** The temperature/tint field metadata from the ranges table. */
  fields: readonly EditFieldMeta[];
  /** Needed for the Auto preset (samples the image mean); null before it is ready. */
  renderer: Renderer | null;
}

/** Grey-world Auto: neutralise the image's average colour. */
function autoWhiteBalance(
  renderer: Renderer | null,
  params: EditParams,
): { temperature: number; tint: number } | null {
  if (!renderer) return null;
  // Sample with white balance reset so Auto is absolute, not incremental.
  const sample = renderer.readHistogramSample({ ...params, temperature: 0, tint: 0 });
  if (!sample) return null;
  const data = sample.data;
  let r = 0;
  let g = 0;
  let b = 0;
  const pixels = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i] as number;
    g += data[i + 1] as number;
    b += data[i + 2] as number;
  }
  // The sample is sRGB-encoded; decode the per-channel mean back to linear light.
  const linear = (sum: number) => srgbToLinear(sum / pixels / 255);
  return neutralizingWhiteBalance([linear(r), linear(g), linear(b)]);
}

export function WhiteBalanceControls({ fields, renderer }: WhiteBalanceControlsProps) {
  const params = useEditStore((state) => state.params);
  const setParam = useEditStore((state) => state.setParam);
  const setParams = useEditStore((state) => state.setParams);
  const commit = useEditStore((state) => state.commit);
  const isPicking = useToolStore((state) => state.isPickingWhiteBalance);
  const startPick = useToolStore((state) => state.startWhiteBalancePick);
  const stopPick = useToolStore((state) => state.stopWhiteBalancePick);

  function applyPreset(name: string): void {
    if (name === AUTO) {
      const auto = autoWhiteBalance(renderer, params);
      if (auto) {
        setParams(auto);
        commit('White balance: Auto');
      }
      return;
    }
    const preset = WHITE_BALANCE_PRESETS[name];
    if (preset) {
      setParams(preset);
      commit(`White balance: ${name}`);
    }
  }

  return (
    <>
      <div className={styles.wbTools}>
        <select
          className={styles.wbPreset}
          value=""
          onChange={(event) => applyPreset(event.target.value)}
          aria-label="White balance preset"
        >
          <option value="" disabled>
            Preset…
          </option>
          {WHITE_BALANCE_PRESET_NAMES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
          <option value={AUTO}>{AUTO}</option>
        </select>
        <button
          type="button"
          className={styles.wbEyedropper}
          aria-pressed={isPicking}
          onClick={() => (isPicking ? stopPick() : startPick())}
        >
          {isPicking ? 'Click the photo…' : 'Sample neutral'}
        </button>
      </div>
      {fields.map((field) => {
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
      })}
    </>
  );
}
