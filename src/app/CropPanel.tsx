import styles from '@/app/AppShell.module.css';
import { ASPECT_PRESETS } from '@/app/CropTool';
import { EDIT_RANGES } from '@/edits/ranges';
import { useEditStore } from '@/store/editStore';
import { useToolStore } from '@/store/toolStore';
import { Slider } from '@/ui/Slider';

const OVERLAY_ICONS = { thirds: '⅓', golden: 'φ', diagonal: '╲', none: '○' } as const;
const formatAngle = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(1)}°`;

/** Crop options shown under the Crop button while cropping: aspect, overlay, angle. */
export function CropPanel() {
  const cropRatio = useToolStore((state) => state.cropRatio);
  const setCropRatio = useToolStore((state) => state.setCropRatio);
  const overlay = useToolStore((state) => state.cropOverlay);
  const cycleOverlay = useToolStore((state) => state.cycleCropOverlay);
  const angle = useEditStore((state) => state.params.perspRotate);
  const setParam = useEditStore((state) => state.setParam);
  const commit = useEditStore((state) => state.commit);
  const range = EDIT_RANGES.perspRotate;

  return (
    <div className={styles.cropPanel}>
      <div className={styles.cropRatios} role="group" aria-label="Crop aspect ratio">
        {ASPECT_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            className={styles.aiButton}
            aria-pressed={preset.ratio === cropRatio}
            onClick={() => setCropRatio(preset.ratio)}
          >
            {preset.label}
          </button>
        ))}
      </div>
      <Slider
        label="Angle"
        value={angle}
        min={range.min}
        max={range.max}
        step={range.step}
        defaultValue={range.default}
        format={formatAngle}
        onChange={(value) => setParam('perspRotate', value)}
        onCommit={() => commit('Straighten', 'perspRotate')}
      />
      <button
        type="button"
        className={styles.aiButton}
        onClick={cycleOverlay}
        title="Cycle overlay (thirds → golden ratio → diagonal → none)"
      >
        Overlay {OVERLAY_ICONS[overlay]}
      </button>
    </div>
  );
}
