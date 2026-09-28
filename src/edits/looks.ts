/**
 * The "look" (final tone map) options. Stored as a numeric `look` EditParams
 * scalar so it rides the existing persistence / undo / versions plumbing for free;
 * this module gives the values names and labels the renderer and UI share.
 * Framework-free (ARCHITECTURE §1).
 *
 * Draft: which looks to offer, and their labels, are pending owner taste sign-off.
 */

/** No tone map — the adjusted linear image goes straight to the display encode. */
export const LOOK_ORIGINAL = 0;
/** AgX filmic tone map (see engine/shaders/agx.frag). */
export const LOOK_AGX = 1;

/** One selectable look. */
export interface LookOption {
  readonly value: number;
  readonly label: string;
}

/** The looks offered in the UI, in display order. */
export const LOOK_OPTIONS: readonly LookOption[] = [
  { value: LOOK_ORIGINAL, label: 'Original' },
  { value: LOOK_AGX, label: 'AgX' },
];
