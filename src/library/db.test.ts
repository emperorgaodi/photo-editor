// @vitest-environment node
// Node's Blob/File are spec-compliant so fake-indexeddb can structured-clone them;
// jsdom's are not and come back as {} (gotcha G12).
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultChannelCurves } from '@/edits/curve';
import { IDENTITY_GEOMETRY } from '@/edits/geometry';
import { createDefaultEdits } from '@/edits/ranges';
import { toEditState } from '@/edits/migrate';
import {
  checkStoragePressure,
  getBlob,
  getMostRecentPhoto,
  getPhotoRecord,
  photoIdFor,
  putBlob,
  putPhotoRecord,
  resetLibraryDb,
  type PhotoRecord,
} from '@/library/db';

const edits = toEditState(createDefaultEdits(false), IDENTITY_GEOMETRY, defaultChannelCurves());

function record(id: string, updatedAt: number): PhotoRecord {
  return { id, name: `${id}.jpg`, size: 100, lastModified: 1, edits, updatedAt };
}

afterEach(async () => {
  await resetLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('photo-editor');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
});

describe('photoIdFor', () => {
  it('is stable for the same name/size/lastModified and differs otherwise', () => {
    const a = new File(['x'], 'a.jpg', { lastModified: 42 });
    const same = new File(['x'], 'a.jpg', { lastModified: 42 });
    const other = new File(['x'], 'a.jpg', { lastModified: 43 });
    expect(photoIdFor(a)).toBe(photoIdFor(same));
    expect(photoIdFor(a)).not.toBe(photoIdFor(other));
  });
});

describe('photo records', () => {
  it('round-trips a record', async () => {
    await putPhotoRecord(record('p1', 10));
    expect(await getPhotoRecord('p1')).toEqual(record('p1', 10));
  });

  it('returns undefined for an unknown id', async () => {
    expect(await getPhotoRecord('missing')).toBeUndefined();
  });

  it('replaces an existing record on re-put', async () => {
    await putPhotoRecord(record('p1', 10));
    await putPhotoRecord(record('p1', 20));
    expect((await getPhotoRecord('p1'))?.updatedAt).toBe(20);
  });
});

describe('blobs', () => {
  it('round-trips original bytes', async () => {
    const blob = new Blob(['hello'], { type: 'image/jpeg' });
    await putBlob('p1', blob);
    const back = await getBlob('p1');
    // jsdom's Blob has no .text(); size + type prove the bytes round-tripped (gotcha G12).
    expect(back).toBeInstanceOf(Blob);
    expect(back?.size).toBe(5);
    expect(back?.type).toBe('image/jpeg');
  });
});

describe('getMostRecentPhoto', () => {
  it('is undefined when the library is empty', async () => {
    expect(await getMostRecentPhoto()).toBeUndefined();
  });

  it('returns the record with the newest updatedAt', async () => {
    await putPhotoRecord(record('old', 100));
    await putPhotoRecord(record('new', 300));
    await putPhotoRecord(record('mid', 200));
    expect((await getMostRecentPhoto())?.id).toBe('new');
  });
});

describe('checkStoragePressure', () => {
  it('reports a ratio and derives the warning from it', async () => {
    const pressure = await checkStoragePressure();
    expect(pressure.ratio).toBeGreaterThanOrEqual(0);
    expect(pressure.isNearLimit).toBe(pressure.ratio >= 0.8);
  });
});
