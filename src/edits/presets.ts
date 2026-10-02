/**
 * Presets: named sets of adjustment parameters. Pure and framework-free
 * (ARCHITECTURE §1). Geometry (crop/rotate) is deliberately not part of a preset
 * — presets are looks, not framing.
 *
 * The built-in looks below are DRAFTS awaiting the owner's taste sign-off. They
 * only touch parameters that currently render (white balance, exposure, contrast,
 * whites/blacks, vibrance, saturation); highlights/shadows and the presence
 * sliders have no pass yet, so presets leave them at default.
 */
import { createDefaultEdits } from '@/edits/ranges';
import type { EditParams } from '@/edits/types';

export interface Preset {
  id: string;
  name: string;
  params: EditParams;
  /** True for the shipped set; user presets are deletable. */
  builtIn: boolean;
}

/** A full parameter set: defaults with the given fields overridden. */
function look(overrides: Partial<EditParams>): EditParams {
  return { ...createDefaultEdits(false), ...overrides };
}

/** Draft built-in looks — pending owner approval of the actual values. */
export const BUILT_IN_PRESETS: readonly Preset[] = [
  {
    id: 'builtin-mystyle',
    name: 'My Style',
    builtIn: true,
    params: look({
      temperature: 3, tint: 10,
      highlights: -53, shadows: 40, whites: -44, blacks: 38,
      clarity: -2, dehaze: -3,
      vibrance: 13, saturation: 14,
      hslSatOrange: -16,
    }),
  },
  {
    id: 'builtin-punchy',
    name: 'Punchy',
    builtIn: true,
    params: look({ contrast: 25, whites: 15, blacks: -10, vibrance: 20 }),
  },
  {
    id: 'builtin-bw',
    name: 'Black & white',
    builtIn: true,
    params: look({ saturation: -100, contrast: 12 }),
  },
  {
    id: 'builtin-warm',
    name: 'Warm',
    builtIn: true,
    params: look({ temperature: 22, tint: 5, vibrance: 8 }),
  },
  {
    id: 'builtin-faded',
    name: 'Faded',
    builtIn: true,
    params: look({ contrast: -18, blacks: 22, saturation: -12 }),
  },
];

/** Builds a deletable user preset capturing `params`. */
export function makeUserPreset(name: string, params: EditParams): Preset {
  return {
    id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    params,
    builtIn: false,
  };
}
