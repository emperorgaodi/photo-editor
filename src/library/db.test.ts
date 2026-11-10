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
  deleteAnalysisMaps,
  deletePhotoRecord,
  getAnalysisMap,
  getBlob,
  getMostRecentPhoto,
  getPhotoRecord,
  photoIdFor,
  putAnalysisMap,
  putBlob,
  putPhotoRecord,
  resetLibraryDb,
  type AnalysisMap,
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

describe('analysis maps', () => {
  const map = (seed: number): AnalysisMap => ({
    width: 3,
    height: 2,
    data: new Uint8Array([seed, 1, 2, 3, 4, 255]),
    modelId: 'heuristic',
  });

  it('round-trips the exact bytes per photo and kind', async () => {
    await putAnalysisMap('p1', 'subject', map(7));
    await putAnalysisMap('p1', 'depth', map(9));
    const subject = await getAnalysisMap('p1', 'subject');
    expect(subject?.modelId).toBe('heuristic');
    expect([subject?.width, subject?.height]).toEqual([3, 2]);
    expect(Array.from(subject!.data)).toEqual([7, 1, 2, 3, 4, 255]);
    expect(Array.from((await getAnalysisMap('p1', 'depth'))!.data)[0]).toBe(9);
  });

  it('is undefined for a map that was never computed', async () => {
    await putAnalysisMap('p1', 'subject', map(1));
    expect(await getAnalysisMap('p1', 'sky')).toBeUndefined();
    expect(await getAnalysisMap('other', 'subject')).toBeUndefined();
  });

  it('replaces a map on re-put', async () => {
    await putAnalysisMap('p1', 'sky', map(1));
    await putAnalysisMap('p1', 'sky', map(2));
    expect((await getAnalysisMap('p1', 'sky'))?.data[0]).toBe(2);
  });

  it('deleteAnalysisMaps removes only that photo’s maps', async () => {
    await putAnalysisMap('p1', 'subject', map(1));
    await putAnalysisMap('p1', 'depth', map(1));
    await putAnalysisMap('p2', 'subject', map(1));
    await deleteAnalysisMaps('p1');
    expect(await getAnalysisMap('p1', 'subject')).toBeUndefined();
    expect(await getAnalysisMap('p1', 'depth')).toBeUndefined();
    expect(await getAnalysisMap('p2', 'subject')).toBeDefined();
  });

  it('deleting a photo also deletes its analysis maps', async () => {
    await putPhotoRecord(record('p1', 10));
    await putAnalysisMap('p1', 'subject', map(1));
    await deletePhotoRecord('p1');
    expect(await getPhotoRecord('p1')).toBeUndefined();
    expect(await getAnalysisMap('p1', 'subject')).toBeUndefined();
  });

  it('upgrades an existing v3 database without losing photos', async () => {
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open('photo-editor', 3);
      open.onupgradeneeded = () => {
        const db = open.result;
        const photos = db.createObjectStore('photos', { keyPath: 'id' });
        photos.createIndex('updatedAt', 'updatedAt');
        db.createObjectStore('blobs');
        db.createObjectStore('watchedFolders', { keyPath: 'id' });
        photos.add(record('legacy', 5));
      };
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
      open.onerror = () => reject(open.error);
    });
    expect((await getPhotoRecord('legacy'))?.updatedAt).toBe(5);
    await putAnalysisMap('legacy', 'subject', map(3));
    expect((await getAnalysisMap('legacy', 'subject'))?.data[0]).toBe(3);
  });
});

describe('checkStoragePressure', () => {
  it('reports a ratio and derives the warning from it', async () => {
    const pressure = await checkStoragePressure();
    expect(pressure.ratio).toBeGreaterThanOrEqual(0);
    expect(pressure.isNearLimit).toBe(pressure.ratio >= 0.8);
  });
});
