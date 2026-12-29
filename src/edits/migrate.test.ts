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
      locals: [],
      retouch: [],
      patches: [],
      redEye: [],
    });
  });

  it('validates and clamps retouch spots, dropping malformed entries', () => {
    const migrated = migrate({
      version: 1,
      retouch: [
        {
          id: 'a',
          kind: 'clone',
          dst: { x: 0.3, y: 0.4, r: 5 },
          src: { x: 0.6, y: 0.4 },
          feather: 2,
          opacity: -1,
        },
        'nonsense',
        { kind: 'bogus', dst: {}, src: {} },
      ],
    });
    expect(migrated.retouch).toHaveLength(2);
    expect(migrated.retouch[0]).toMatchObject({ id: 'a', kind: 'clone', feather: 1, opacity: 0 });
    expect(migrated.retouch[0]?.dst.r).toBe(1); // clamped to max
    expect(migrated.retouch[1]?.kind).toBe('heal'); // unknown kind → heal
  });

  it('reverses Lens Distortion saved before v2, so the photo looks the same', () => {
    expect(migrate({ version: 1, global: { lensDistortion: 30 } }).global.lensDistortion).toBe(-30);
    expect(migrate({ version: 2, global: { lensDistortion: 30 } }).global.lensDistortion).toBe(30);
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

  it('keeps a local mask name and its add/subtract components', () => {
    const stored = {
      version: CURRENT_VERSION,
      global: createDefaultEdits(false),
      locals: [
        {
          id: 'l1',
          name: 'Face',
          mask: {
            kind: 'radial',
            center: { x: 0.5, y: 0.5 },
            radiusX: 0.2,
            radiusY: 0.2,
            rotation: 0,
            feather: 0.5,
          },
          params: {},
          invert: false,
          components: [
            {
              id: 'c1',
              mode: 'subtract',
              mask: { kind: 'linear', p0: { x: 0, y: 0 }, p1: { x: 0, y: 1 } },
            },
            { id: 'c2', mode: 'bogus', mask: { kind: 'nope' } },
          ],
        },
      ],
    };
    const [local] = migrate(stored).locals;
    expect(local?.name).toBe('Face');
    expect(local?.components).toEqual([
      {
        id: 'c1',
        mode: 'subtract',
        mask: { kind: 'linear', p0: { x: 0, y: 0 }, p1: { x: 0, y: 1 } },
      },
    ]);
  });

  it('defaults locals to [] for a state that predates them', () => {
    const stored = { version: CURRENT_VERSION, global: createDefaultEdits(false) };
    expect(migrate(stored).locals).toEqual([]);
  });

  it('validates and clamps stored locals, dropping malformed masks', () => {
    const stored = {
      version: CURRENT_VERSION,
      global: createDefaultEdits(false),
      locals: [
        {
          id: 'a',
          invert: true,
          mask: {
            kind: 'radial',
            center: { x: 0.5, y: 0.5 },
            radiusX: 0.3,
            radiusY: 0.3,
            rotation: 0,
            feather: 0.5,
          },
          params: { exposure: 99, bogus: 1 }, // exposure clamps to 5, bogus dropped
        },
        { id: 'b', mask: { kind: 'nope' }, params: {} }, // unknown mask → dropped
      ],
    };
    const locals = migrate(stored).locals;
    expect(locals).toHaveLength(1);
    expect(locals[0]!.id).toBe('a');
    expect(locals[0]!.invert).toBe(true);
    expect(locals[0]!.params.exposure).toBe(5);
    expect('bogus' in locals[0]!.params).toBe(false);
  });

  it('keeps subject, sky and depth masks as plain selectors and clamps depth values', () => {
    const stored = {
      version: CURRENT_VERSION,
      global: createDefaultEdits(false),
      locals: [
        // Junk next to the selector (e.g. an old inline coverage array) is dropped.
        { id: 's', mask: { kind: 'subject', coverage: [1, 0], width: 2, height: 1 }, params: {} },
        { id: 'k', mask: { kind: 'sky' }, params: {} },
        { id: 'd', mask: { kind: 'depth', range: [0.8, 0.2], feather: 5 }, params: {} },
        { id: 'e', mask: { kind: 'depth', range: [-1, 9], feather: -3 }, params: {} },
        { id: 'f', mask: { kind: 'depth' }, params: {} },
      ],
    };
    const [subject, sky, reversed, wide, defaults] = migrate(stored).locals;
    expect(subject!.mask).toEqual({ kind: 'subject' });
    expect(sky!.mask).toEqual({ kind: 'sky' });
    // far is raised to near when the range is reversed; feather clamps to 0..1
    expect(reversed!.mask).toEqual({ kind: 'depth', range: [0.8, 0.8], feather: 1 });
    expect(wide!.mask).toEqual({ kind: 'depth', range: [0, 1], feather: 0 });
    expect(defaults!.mask).toEqual({ kind: 'depth', range: [0, 0.5], feather: 0.15 });
  });

  it('validates a local’s feather/edge refinement and drops a neutral or malformed one', () => {
    const radial = {
      kind: 'radial',
      center: { x: 0.5, y: 0.5 },
      radiusX: 0.3,
      radiusY: 0.3,
      rotation: 0,
      feather: 0.5,
    };
    const stored = {
      version: CURRENT_VERSION,
      global: createDefaultEdits(false),
      locals: [
        { id: 'a', mask: radial, params: {}, refine: { feather: 0.4, edge: 0.5 } },
        { id: 'b', mask: radial, params: {}, refine: { feather: 9, edge: -9 } }, // clamps
        { id: 'c', mask: radial, params: {}, refine: { feather: 0, edge: 0 } }, // neutral → dropped
        { id: 'd', mask: radial, params: {}, refine: 'nope' }, // malformed → dropped
        { id: 'e', mask: radial, params: {}, refine: { feather: 'x', edge: 0.2 } }, // bad number → 0
        { id: 'f', mask: radial, params: {} }, // none
      ],
    };
    const [a, b, c, d, e, f] = migrate(stored).locals;
    expect(a!.refine).toEqual({ feather: 0.4, edge: 0.5 });
    expect(b!.refine).toEqual({ feather: 1, edge: -1 });
    expect('refine' in c!).toBe(false);
    expect('refine' in d!).toBe(false);
    expect(e!.refine).toEqual({ feather: 0, edge: 0.2 });
    expect('refine' in f!).toBe(false);
  });

  it('keeps a patch’s rect when it is whole numbers, and loads legacy patches without one', () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const migrated = migrate({
      version: 1,
      patches: [
        { id: 'legacy', blob },
        { id: 'cropped', blob, rect: { x: 10, y: 20, width: 30, height: 40 } },
        { id: 'bad-size', blob, rect: { x: 1, y: 2, width: 0, height: 5 } },
        { id: 'bad-type', blob, rect: { x: 1.5, y: 2, width: 3, height: 4 } },
        { id: 'negative', blob, rect: { x: -1, y: 2, width: 3, height: 4 } },
        { id: 'no-blob', rect: { x: 1, y: 2, width: 3, height: 4 } },
      ],
    });
    expect(migrated.patches.map((p) => p.id)).toEqual([
      'legacy',
      'cropped',
      'bad-size',
      'bad-type',
      'negative',
    ]);
    expect(migrated.patches[0]!.rect).toBeUndefined();
    expect(migrated.patches[1]!.rect).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    // A malformed rect is ignored rather than trusted (the patch then reads as full-frame).
    expect(migrated.patches.slice(2).every((p) => p.rect === undefined)).toBe(true);
  });

  it('migrates a legacy bare-array curve into the master channel', () => {
    const legacyArray = [
      { x: 0, y: 0.2 },
      { x: 1, y: 0.9 },
    ];
    // Pre-per-channel builds stored `curve` as a plain point array.
    const stored = {
      version: CURRENT_VERSION,
      global: createDefaultEdits(false),
      curve: legacyArray,
    };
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
