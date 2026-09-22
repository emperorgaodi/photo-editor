import { describe, expect, it } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { createDefaultEdits } from '@/edits/ranges';
import { CURRENT_VERSION, EditMigrationError, migrate, toEditState } from '@/edits/migrate';

describe('toEditState', () => {
  it('stamps the current version and carries params + geometry + curve', () => {
    const params = { ...createDefaultEdits(false), exposure: 1.5 };
    const curve = defaultChannelCurves();
    const state = toEditState(params, IDENTITY_GEOMETRY, curve);
    expect(state).toEqual({
      version: CURRENT_VERSION,
      global: params,
      geometry: IDENTITY_GEOMETRY,
      curve,
    });
  });

  it('round-trips through JSON and back via migrate', () => {
    const params = { ...createDefaultEdits(false), contrast: 40, saturation: -20 };
    const geometry = { ...IDENTITY_GEOMETRY, rotate90: 1 as const, flipH: true };
    const curve = {
      ...defaultChannelCurves(),
      master: [
        { x: 0, y: 0.1 },
        { x: 0.5, y: 0.7 },
        { x: 1, y: 1 },
      ],
    };
    const restored = migrate(JSON.parse(JSON.stringify(toEditState(params, geometry, curve))));
    expect(restored.global).toEqual(params);
    expect(restored.geometry).toEqual(geometry);
    expect(restored.curve).toEqual(curve);
  });

  it('migrates a legacy bare-array curve into the master channel', () => {
    const legacyArray = [
      { x: 0, y: 0.2 },
      { x: 1, y: 0.9 },
    ];
    // Pre-per-channel builds stored `curve` as a plain point array.
    const stored = { version: CURRENT_VERSION, global: createDefaultEdits(false), curve: legacyArray };
    const restored = migrate(stored);
    expect(restored.curve.master).toEqual(legacyArray);
    expect(restored.curve.red).toEqual(defaultChannelCurves().red);
  });
});

describe('migrate', () => {
  it('clamps out-of-range numbers to the documented bounds', () => {
    const state = migrate({ version: 1, global: { exposure: 999, temperature: -999 } });
    expect(state.global.exposure).toBe(5);
    expect(state.global.temperature).toBe(-100);
  });

  it('fills missing fields with defaults and drops unknown keys', () => {
    const state = migrate({ version: 1, global: { bogus: 5 } });
    expect(state.global).toEqual(createDefaultEdits(false));
    expect('bogus' in state.global).toBe(false);
  });

  it('defaults geometry when it is missing or malformed', () => {
    expect(migrate({ version: 1, global: {} }).geometry).toEqual(IDENTITY_GEOMETRY);
    expect(migrate({ version: 1, geometry: { rotate90: 7 } }).geometry).toEqual(IDENTITY_GEOMETRY);
  });

  it('keeps a valid geometry and clamps the crop to 0..1', () => {
    const state = migrate({
      version: 1,
      geometry: { crop: { x: -1, y: 0.2, width: 2, height: 0.5 }, rotate90: 2, flipV: true },
    });
    expect(state.geometry).toEqual({
      crop: { x: 0, y: 0.2, width: 1, height: 0.5 },
      rotate90: 2,
      flipH: false,
      flipV: true,
    });
  });

  it('refuses a state from a newer build without discarding it', () => {
    try {
      migrate({ version: CURRENT_VERSION + 1, global: {} });
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(EditMigrationError);
      expect((error as EditMigrationError).code).toBe('newer');
    }
  });

  it('rejects a shape with no numeric version', () => {
    expect(() => migrate(null)).toThrow(EditMigrationError);
    expect(() => migrate({ global: {} })).toThrow(EditMigrationError);
  });
});
