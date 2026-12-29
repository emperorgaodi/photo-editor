/** Leaves out the effects of panel sections the user has switched off. */
import type { ChannelCurves } from '@/edits/curve';
import type { LocalAdjustment } from '@/edits/mask';
import { EDIT_GROUPS, createDefaultEdits } from '@/edits/ranges';
import type { RedEyeSpot } from '@/edits/redEye';
import type { EditParams } from '@/edits/types';

const SECTION_TO_GROUPS: Record<string, readonly string[]> = {
  basic: ['whiteBalance', 'tone', 'presence'],
  toneCurve: ['parametricCurve'],
  bwMix: ['bwMix'],
  hsl: ['hslHue', 'hslSat', 'hslLum'],
  grading: ['gradeShadows', 'gradeMidtones', 'gradeHighlights'],
  detail: ['detail'],
  lens: ['lensCorrections'],
  perspective: ['perspective'],
  effects: ['effects', 'grain'],
  calibration: ['calibration'],
};

const DEFAULTS = createDefaultEdits(false);

/** The parts of a photo's edits that a section switch can leave out. */
export interface SwitchableEdits {
  readonly params: EditParams;
  readonly curve: ChannelCurves | undefined;
  readonly locals: readonly LocalAdjustment[];
  readonly redEye: readonly RedEyeSpot[];
}

let last: { inputs: readonly unknown[]; result: SwitchableEdits } | null = null;

/**
 * The edits to render with when the `disabled` sections are switched off. The preview, the
 * histogram and everything that saves or prints a photo must use this, so that they agree.
 *
 * Unchanged inputs return the same objects: the renderer compares by identity to decide
 * whether panning can reuse the last frame.
 *
 * ponytail: Fill and Remove stay when Masking is off, because they are baked into the source
 * photo; leaving them out would mean composing the photo again on every switch.
 */
export function withoutSections(
  { params, curve, locals, redEye }: SwitchableEdits,
  disabled: readonly string[],
): SwitchableEdits {
  if (disabled.length === 0) return { params, curve, locals, redEye };
  const inputs = [params, curve, locals, redEye, disabled];
  if (last && inputs.every((value, i) => value === last!.inputs[i])) return last.result;
  const groupIds = disabled.flatMap((section) => SECTION_TO_GROUPS[section] ?? []);
  const keys = EDIT_GROUPS.filter((group) => groupIds.includes(group.id)).flatMap((group) =>
    group.fields.map((field) => field.key),
  );
  const areMasksOff = disabled.includes('masks');
  const result = {
    params: { ...params, ...Object.fromEntries(keys.map((key) => [key, DEFAULTS[key]])) },
    curve: disabled.includes('toneCurve') ? undefined : curve,
    locals: areMasksOff ? [] : locals,
    redEye: areMasksOff ? [] : redEye,
  };
  last = { inputs, result };
  return result;
}
