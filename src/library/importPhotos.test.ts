// @vitest-environment node
// Node's Blob/File structured-clone cleanly for fake-indexeddb (gotcha G12).
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  deletePhotoRecord,
  getAllPhotos,
  getBlob,
  putPhotoRecord,
  resetLibraryDb,
  softDeletePhotoRecord,
} from '@/library/db';
import { importFiles } from '@/library/importPhotos';

/** Closes the connection and wipes the data (resetLibraryDb only closes). */
async function wipeDb(): Promise<void> {
  await resetLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('photo-editor');
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

afterEach(wipeDb);

/** A tiny fake image File. */
function imageFile(name: string, lastModified = 1000): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png', lastModified });
}

describe('importFiles', () => {
  beforeEach(wipeDb);

  it('catalogues new images and reports progress', async () => {
    const seen: number[] = [];
    const result = await importFiles([imageFile('a.png'), imageFile('b.png')], (done) =>
      seen.push(done),
    );
    expect(result).toEqual({ imported: 2, skipped: 0 });
    expect(seen).toEqual([1, 2]);
    expect(await getAllPhotos()).toHaveLength(2);
  });

  it('skips duplicates by (name, size, lastModified)', async () => {
    await importFiles([imageFile('a.png')]);
    const result = await importFiles([imageFile('a.png'), imageFile('c.png')]);
    expect(result).toEqual({ imported: 1, skipped: 1 });
    expect(await getAllPhotos()).toHaveLength(2);
  });

  it('backfills the folder tag when re-importing an untagged photo under a folder', async () => {
    await importFiles([imageFile('a.png')]); // first import, no folder
    expect((await getAllPhotos())[0]?.folder).toBeUndefined();

    const result = await importFiles([imageFile('a.png')], undefined, 'Trip');
    expect(result).toEqual({ imported: 0, skipped: 1 }); // not re-imported
    const photos = await getAllPhotos();
    expect(photos).toHaveLength(1); // no duplicate
    expect(photos[0]?.folder).toBe('Trip'); // tag backfilled
  });

  it('skips non-image files', async () => {
    const doc = new File(['x'], 'notes.txt', { type: 'text/plain' });
    const result = await importFiles([doc]);
    expect(result).toEqual({ imported: 0, skipped: 1 });
    expect(await getAllPhotos()).toHaveLength(0);
  });
});

describe('importing a photo the library already knows', () => {
  beforeEach(wipeDb);

  it('brings back a deleted photo', async () => {
    await importFiles([imageFile('a.png')]);
    await softDeletePhotoRecord((await getAllPhotos())[0]!.id);

    expect(await importFiles([imageFile('a.png')])).toEqual({ imported: 1, skipped: 0 });
    expect(await getAllPhotos()).toHaveLength(1);
  });

  it('stores the file when only its edits arrived through sync', async () => {
    const file = imageFile('a.png');
    await importFiles([file]);
    const [record] = await getAllPhotos();
    await deletePhotoRecord(record!.id);
    await putPhotoRecord(record!);

    await importFiles([file]);

    expect(await getBlob(record!.id)).toBeDefined();
  });
});
