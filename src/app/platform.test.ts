// @vitest-environment node
import { describe, expect, test } from 'vitest';
import { isMacPlatform, isModKey, modShortcutLabel } from '@/app/platform';

describe('platform shortcuts', () => {
  test('detects macOS from User-Agent Client Hints or the legacy platform string', () => {
    expect(isMacPlatform({ userAgentData: { platform: 'macOS' } })).toBe(true);
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ userAgentData: { platform: 'Windows' }, platform: 'MacIntel' })).toBe(
      false,
    );
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
    expect(isMacPlatform({})).toBe(false);
  });

  test('Mod is Command on macOS and Ctrl elsewhere', () => {
    expect(isModKey({ metaKey: true, ctrlKey: false }, true)).toBe(true);
    expect(isModKey({ metaKey: false, ctrlKey: true }, true)).toBe(false);
    expect(isModKey({ metaKey: false, ctrlKey: true }, false)).toBe(true);
    expect(isModKey({ metaKey: true, ctrlKey: false }, false)).toBe(false);
  });

  test('labels shortcuts the way each platform writes them', () => {
    expect(modShortcutLabel('o', true)).toBe('⌘O');
    expect(modShortcutLabel('o', false)).toBe('Ctrl+O');
  });
});
