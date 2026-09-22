import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { toEditState } from '@/edits/migrate';
import { createDefaultEdits } from '@/edits/ranges';
import { getPhotoRecord, putPhotoRecord, resetLibraryDb } from '@/library/db';
import { useEditStore } from '@/store/editStore';
import { useVersionStore } from '@/store/versionStore';

const PHOTO_ID = 'photo-1';

function baseEdits() {
  return toEditState(createDefaultEdits(false), IDENTITY_GEOMETRY, defaultChannelCurves());
}

beforeEach(async () => {
  await putPhotoRecord({
    id: PHOTO_ID,
    name: 'p.jpg',
    size: 1,
    lastModified: 1,
    edits: baseEdits(),
    updatedAt: 1,
  });
  useVersionStore.getState().setPhoto(PHOTO_ID, []);
  useEditStore.getState().reset();
});

afterEach(async () => {
  // Let any fire-and-forget saveVersions writes finish before closing the DB.
  await new Promise((resolve) => setTimeout(resolve, 20));
  await resetLibraryDb();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase('photo-editor');
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
  });
});

describe('versionStore', () => {
  it('creates a version from the current edits and persists it', async () => {
    useEditStore.getState().setParam('exposure', 2);
    useVersionStore.getState().create('Bright');

    const versions = useVersionStore.getState().versions;
    expect(versions).toHaveLength(1);
    expect(versions[0]?.name).toBe('Bright');
    expect(versions[0]?.edits.global.exposure).toBe(2);

    await new Promise((resolve) => setTimeout(resolve, 20));
    const record = await getPhotoRecord(PHOTO_ID);
    expect(record?.versions?.[0]?.name).toBe('Bright');
  });

  it('does nothing without a loaded photo', () => {
    useVersionStore.getState().setPhoto(null, []);
    useVersionStore.getState().create('Ignored');
    expect(useVersionStore.getState().versions).toHaveLength(0);
  });

  it('restores a version as one undo step', () => {
    useEditStore.getState().setParam('contrast', 30);
    useVersionStore.getState().create('Punchy');
    const versionId = useVersionStore.getState().versions[0]!.id;

    // Move away from the saved look and commit it as a history step, then restore.
    useEditStore.getState().setParam('contrast', -50);
    useEditStore.getState().commit('Contrast');
    const stepsBefore = useEditStore.getState().history.entries.length;
    useVersionStore.getState().restore(versionId);

    expect(useEditStore.getState().params.contrast).toBe(30);
    expect(useEditStore.getState().history.entries.length).toBe(stepsBefore + 1);
    // The restore is itself one undo step back to the pre-restore state.
    useEditStore.getState().undo();
    expect(useEditStore.getState().params.contrast).toBe(-50);
  });

  it('renames and removes a version, persisting each change', async () => {
    useVersionStore.getState().create('First');
    const id = useVersionStore.getState().versions[0]!.id;

    useVersionStore.getState().rename(id, 'Renamed');
    expect(useVersionStore.getState().versions[0]?.name).toBe('Renamed');

    useVersionStore.getState().remove(id);
    expect(useVersionStore.getState().versions).toHaveLength(0);

    await new Promise((resolve) => setTimeout(resolve, 20));
    const record = await getPhotoRecord(PHOTO_ID);
    expect(record?.versions).toHaveLength(0);
  });
});
