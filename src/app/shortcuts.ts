/**
 * Central keyboard shortcut registry (#51).
 *
 * Single source of truth for the cheat-sheet overlay and command palette.
 * Actual handlers live in their respective components; this map documents
 * and names every shortcut so they never drift out of sync.
 */
import { isMacPlatform } from '@/app/platform';

export type ShortcutScope = 'global' | 'develop' | 'library' | 'loupe' | 'crop';

export interface Shortcut {
  /** Human-readable name shown in cheat sheet and palette. */
  label: string;
  /** Display key(s), e.g. "R", "Mod+Z", "1–5". */
  keys: string;
  /** Which context this applies in. */
  scope: ShortcutScope;
  /** Scope grouping label for cheat sheet. */
  group: string;
}

function modKey(): string {
  return isMacPlatform() ? '⌘' : 'Ctrl+';
}

/**
 * All registered shortcuts.  The `keys` field is display-only — handlers are
 * wired in the component that owns the action.
 */
export function getShortcuts(): Shortcut[] {
  const Mod = modKey();
  return [
    // ---- Global ----
    { label: 'Undo', keys: `${Mod}Z`, scope: 'global', group: 'Edit' },
    { label: 'Redo', keys: `${Mod}Shift+Z / ${Mod}Y`, scope: 'global', group: 'Edit' },
    { label: 'Copy settings', keys: `${Mod}Shift+C`, scope: 'global', group: 'Edit' },
    { label: 'Paste settings', keys: `${Mod}Shift+V`, scope: 'global', group: 'Edit' },
    { label: 'Save version', keys: `${Mod}Shift+S`, scope: 'global', group: 'Edit' },
    { label: 'Export photo', keys: `${Mod}E`, scope: 'global', group: 'Edit' },
    { label: 'Command palette', keys: `${Mod}K`, scope: 'global', group: 'Navigation' },
    { label: 'Keyboard shortcuts', keys: '?', scope: 'global', group: 'Navigation' },
    // ---- Develop ----
    { label: 'Toggle before/after', keys: '\\', scope: 'develop', group: 'View' },
    { label: 'Toggle split view', keys: 'Y', scope: 'develop', group: 'View' },
    { label: 'Toggle clipping', keys: 'J', scope: 'develop', group: 'View' },
    { label: 'Crop tool', keys: 'R', scope: 'develop', group: 'Tools' },
    { label: 'Retouch / Heal tool', keys: 'H', scope: 'develop', group: 'Tools' },
    { label: 'Toggle mask overlay', keys: 'O', scope: 'develop', group: 'Tools' },
    // ---- Crop (tool active) ----
    { label: 'Confirm crop', keys: 'Enter', scope: 'crop', group: 'Crop' },
    { label: 'Cancel crop', keys: 'Esc', scope: 'crop', group: 'Crop' },
    // ---- Library ----
    { label: 'Open loupe view', keys: 'E', scope: 'library', group: 'Navigation' },
    // ---- Loupe ----
    { label: 'Next photo', keys: '→', scope: 'loupe', group: 'Navigation' },
    { label: 'Previous photo', keys: '←', scope: 'loupe', group: 'Navigation' },
    { label: 'Close loupe', keys: 'E / Esc', scope: 'loupe', group: 'Navigation' },
    { label: 'Rate 1–5 stars', keys: '1–5', scope: 'loupe', group: 'Rating' },
    { label: 'Clear rating', keys: '0', scope: 'loupe', group: 'Rating' },
    { label: 'Pick', keys: 'P', scope: 'loupe', group: 'Rating' },
    { label: 'Reject', keys: 'X', scope: 'loupe', group: 'Rating' },
    { label: 'Clear flag', keys: 'U', scope: 'loupe', group: 'Rating' },
    { label: 'Next unreviewed', keys: 'N', scope: 'loupe', group: 'Rating' },
  ];
}
