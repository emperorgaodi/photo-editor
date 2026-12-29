/** Leaves out the effects of panel sections the user has switched off. */
import type { ChannelCurves } from '@/edits/curve';
import { EDIT_GROUPS, createDefaultEdits } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

const SECTION_TO_GROUPS: Record<string, readonly string[]> = {
  basic: ['whiteBalance', 'tone', 'presence'],
  hsl: ['hslHue', 'hslSat', 'hslLum'],
  grading: ['gradeShadows', 'gradeMidtones', 'gradeHighlights'],
  detail: ['detail'],
  lens: ['lensCorrections'],
  perspective: ['perspective'],
  effects: ['effects', 'grain'],
  calibration: ['calibration'],
};

const DEFAULTS = createDefaultEdits(false);

export interface RenderSettings {
  readonly params: EditParams;
  readonly curve: ChannelCurves | undefined;
}

type Inputs = readonly [EditParams, ChannelCurves, readonly string[]];
let last: { inputs: Inputs; result: RenderSettings } | null = null;

/**
 * The settings to render with when the `disabled` sections are switched off. The preview
 * and everything that saves or prints a photo must use this, so that they agree.
 *
 * Unchanged inputs return the same objects: the renderer compares by identity to decide
 * whether panning can reuse the last frame.
 */
export function withoutSections(...inputs: Inputs): RenderSettings {
  const [params, curve, disabled] = inputs;
  if (disabled.length === 0) return { params, curve };
  if (last && inputs.every((value, i) => value === last!.inputs[i])) return last.result;
  const groupIds = disabled.flatMap((section) => SECTION_TO_GROUPS[section] ?? []);
  const keys = EDIT_GROUPS.filter((group) => groupIds.includes(group.id)).flatMap((group) =>
    group.fields.map((field) => field.key),
  );
  const result = {
    params: { ...params, ...Object.fromEntries(keys.map((key) => [key, DEFAULTS[key]])) },
    curve: disabled.includes('toneCurve') ? undefined : curve,
  };
  last = { inputs, result };
  return result;
}
