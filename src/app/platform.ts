/**
 * Platform conventions for keyboard shortcuts (ARCHITECTURE §11).
 *
 * Detecting the OS is acceptable here because the primary modifier is a
 * convention (⌘ on macOS, Ctrl elsewhere), not a capability.
 */

interface NavigatorWithUserAgentData {
  platform?: string;
  /** Not yet in TypeScript's DOM types; Chromium only. */
  userAgentData?: { platform: string };
}

const MAC_PLATFORM = /mac/i;

/** Whether the user is on macOS (including iPadOS reporting as Mac). */
export function isMacPlatform(
  nav: NavigatorWithUserAgentData = globalThis.navigator ?? {},
): boolean {
  return MAC_PLATFORM.test(nav.userAgentData?.platform ?? nav.platform ?? '');
}

/** True when the platform's primary shortcut modifier is held: ⌘ on macOS, Ctrl elsewhere. */
export function isModKey(
  event: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'>,
  isMac = isMacPlatform(),
): boolean {
  return isMac ? event.metaKey : event.ctrlKey;
}

/** How to display a Mod shortcut, e.g. `⌘O` on macOS and `Ctrl+O` elsewhere. */
export function modShortcutLabel(key: string, isMac = isMacPlatform()): string {
  return isMac ? `⌘${key.toUpperCase()}` : `Ctrl+${key.toUpperCase()}`;
}
