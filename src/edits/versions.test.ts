import { describe, expect, it } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { toEditState } from '@/edits/migrate';
import { createDefaultEdits } from '@/edits/ranges';
import { makeVersion } from '@/edits/versions';

const edits = toEditState(createDefaultEdits(false), IDENTITY_GEOMETRY, defaultChannelCurves());

describe('makeVersion', () => {
  it('captures the name and edits with a version id and timestamp', () => {
    const before = Date.now();
    const version = makeVersion('Draft', edits);
    expect(version.name).toBe('Draft');
    expect(version.edits).toEqual(edits);
    expect(version.id.startsWith('version-')).toBe(true);
    expect(version.createdAt).toBeGreaterThanOrEqual(before);
  });

  it('gives distinct ids to versions made in the same tick', () => {
    const ids = new Set(Array.from({ length: 20 }, () => makeVersion('v', edits).id));
    expect(ids.size).toBe(20);
  });
});
