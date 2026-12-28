/** Lightroom-style colour-grading wheels: angle = hue, distance from centre = saturation. */
import { useRef } from 'react';
import styles from '@/app/ColorWheels.module.css';
import { EDIT_RANGES } from '@/edits/ranges';
import type { EditKey } from '@/edits/types';
import { useEditStore } from '@/store/editStore';

interface WheelDef {
  label: string;
  hue: EditKey;
  sat: EditKey;
  lum: EditKey;
}

const WHEELS: readonly WheelDef[] = [
  { label: 'Shadows', hue: 'gradeShadowHue', sat: 'gradeShadowSat', lum: 'gradeShadowLum' },
  { label: 'Midtones', hue: 'gradeMidHue', sat: 'gradeMidSat', lum: 'gradeMidLum' },
  { label: 'Highlights', hue: 'gradeHighHue', sat: 'gradeHighSat', lum: 'gradeHighLum' },
];

/** Hue (deg, clockwise from the right) and saturation (0..100) for a point inside the wheel. */
export function pointToHueSat(
  dx: number,
  dy: number,
  radius: number,
): { hue: number; sat: number } {
  const hue = Math.round(((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360);
  const sat = Math.round(Math.min(1, Math.hypot(dx, dy) / radius) * 100);
  return { hue, sat };
}

function Wheel({ def }: { def: WheelDef }) {
  const hue = useEditStore((s) => s.params[def.hue]);
  const sat = useEditStore((s) => s.params[def.sat]);
  const lum = useEditStore((s) => s.params[def.lum]);
  const setParams = useEditStore((s) => s.setParams);
  const setParam = useEditStore((s) => s.setParam);
  const commit = useEditStore((s) => s.commit);
  const discRef = useRef<HTMLDivElement>(null);

  function applyPointer(e: React.PointerEvent): void {
    const rect = discRef.current!.getBoundingClientRect();
    const r = rect.width / 2;
    const next = pointToHueSat(e.clientX - rect.left - r, e.clientY - rect.top - r, r);
    setParams({ [def.hue]: next.hue, [def.sat]: next.sat });
  }

  const rad = (hue * Math.PI) / 180;
  const dotX = 50 + Math.cos(rad) * (sat / 2);
  const dotY = 50 + Math.sin(rad) * (sat / 2);

  return (
    <div className={styles.wheel}>
      <span className={styles.label}>{def.label}</span>
      <div
        ref={discRef}
        className={styles.disc}
        role="slider"
        aria-label={`${def.label} hue and saturation`}
        aria-valuetext={`Hue ${hue}°, saturation ${sat}`}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          applyPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) applyPointer(e);
        }}
        onPointerUp={() => commit(`${def.label} colour`, def.hue)}
        onDoubleClick={() => {
          setParams({
            [def.hue]: EDIT_RANGES[def.hue].default,
            [def.sat]: EDIT_RANGES[def.sat].default,
          });
          commit(`Reset ${def.label} colour`);
        }}
      >
        <span className={styles.dot} style={{ left: `${dotX}%`, top: `${dotY}%` }} />
      </div>
      <input
        type="range"
        className={styles.lum}
        aria-label={`${def.label} luminance`}
        min={EDIT_RANGES[def.lum].min}
        max={EDIT_RANGES[def.lum].max}
        step={EDIT_RANGES[def.lum].step}
        value={lum}
        onChange={(e) => setParam(def.lum, Number(e.target.value))}
        onPointerUp={() => commit(`${def.label} luminance`, def.lum)}
        onKeyUp={() => commit(`${def.label} luminance`, def.lum)}
        onDoubleClick={() => {
          setParam(def.lum, EDIT_RANGES[def.lum].default);
          commit(`Reset ${def.label} luminance`);
        }}
      />
      <span className={styles.readout}>
        {hue}° · {sat}
      </span>
    </div>
  );
}

export function ColorWheels() {
  return (
    <div className={styles.row}>
      {WHEELS.map((def) => (
        <Wheel key={def.label} def={def} />
      ))}
    </div>
  );
}
