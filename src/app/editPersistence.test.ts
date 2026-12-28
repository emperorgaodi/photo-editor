// @vitest-environment node
// Node's Blob/File structured-clone cleanly for fake-indexeddb (gotcha G12).
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  getCurrentPhotoId,
  openPhotoWithPersistence,
  openStoredPhoto,
  restoreLastPhoto,
  startEditAutosave,
} from '@/app/editPersistence';
import {
  getAllPhotos,
  getPhotoRecord,
  photoIdFor,
  resetLibraryDb,
  softDeletePhotoRecord,
} from '@/library/db';
import { useEditStore } from '@/store/editStore';
import { useLibraryStore } from '@/store/libraryStore';
import { usePhotoStore } from '@/store/photoStore';

vi.mock('@/io/exif', () => ({ readMetadata: () => Promise.resolve(null) }));

const photo = (name: string) => new File(['pixels'], name, { lastModified: 1 });
const open = () => Promise.resolve();
const exposureOf = async (file: File) =>
  (await getPhotoRecord(photoIdFor(file)))?.edits.global.exposure;

let stopAutosave: () => void;

beforeEach(() => {
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', new EventTarget());
  stopAutosave = startEditAutosave();
});

afterEach(async () => {
  stopAutosave();
  await vi.waitFor(() => getAllPhotos());
  await resetLibraryDb();
  await new Promise((resolve) => (indexedDB.deleteDatabase('photo-editor').onsuccess = resolve));
  vi.unstubAllGlobals();
});

test('edits made while the next photo decodes are saved to the photo they were made on', async () => {
  const [a, b] = [photo('a.jpg'), photo('b.jpg')];
  await openPhotoWithPersistence(open, a);

  await openPhotoWithPersistence(async () => useEditStore.getState().setParam('exposure', 2), b);

  expect(await exposureOf(a)).toBe(2);
  expect(await exposureOf(b)).toBe(0);
  expect(useEditStore.getState().params.exposure).toBe(0);
});

test('hiding the tab saves at once, without waiting for the autosave delay', async () => {
  const a = photo('a.jpg');
  await openPhotoWithPersistence(open, a);
  useEditStore.getState().addRedEye(0.5, 0.5, 0.1);

  document.dispatchEvent(new Event('visibilitychange'));

  await vi.waitFor(
    async () => expect((await getPhotoRecord(photoIdFor(a)))?.edits.redEye).toHaveLength(1),
    { timeout: 300 },
  );
});

test('a virtual copy opens with its own edits and leaves the original alone', async () => {
  const a = photo('a.jpg');
  await openPhotoWithPersistence(open, a);
  const copyId = (await useLibraryStore.getState().createVirtualCopy(photoIdFor(a)))!;

  await openStoredPhoto(open, copyId);
  useEditStore.getState().setParam('exposure', 1);
  await openPhotoWithPersistence(open, a);

  expect((await getPhotoRecord(copyId))?.edits.global.exposure).toBe(1);
  expect(await exposureOf(a)).toBe(0);
  expect(await getAllPhotos()).toHaveLength(2);
});

test('opening an older photo that finishes late does not take over from the newer one', async () => {
  const [a, b] = [photo('a.jpg'), photo('b.jpg')];
  let finishA = () => {};
  const openingA = openPhotoWithPersistence(() => new Promise((r) => (finishA = r)), a);
  await openPhotoWithPersistence(open, b);
  finishA();
  await openingA;

  expect(getCurrentPhotoId()).toBe(photoIdFor(b));
});

test('a reload does not bring back a deleted photo', async () => {
  vi.resetModules();
  const fresh = await import('@/app/editPersistence');
  const db = await import('@/library/db');
  const [a, b] = [photo('a.jpg'), photo('b.jpg')];
  await openPhotoWithPersistence(open, a);
  await openPhotoWithPersistence(open, b);
  await softDeletePhotoRecord(photoIdFor(b));

  expect(await fresh.restoreLastPhoto(open)).toBe('a.jpg');
  expect(await restoreLastPhoto(open)).toBeNull(); // This session already has a photo open.
  await db.resetLibraryDb();
});

test('opening from the library names the photo, and says so when it cannot be opened', async () => {
  const [a, b] = [photo('a.jpg'), photo('b.jpg')];
  await openPhotoWithPersistence(open, a);
  await openPhotoWithPersistence(open, b);

  await openStoredPhoto(open, photoIdFor(a));
  expect(usePhotoStore.getState().fileName).toBe('a.jpg');

  await openStoredPhoto(() => Promise.reject(new Error('Corrupt.')), photoIdFor(b));
  expect(usePhotoStore.getState()).toMatchObject({ fileName: 'a.jpg', status: 'idle' });
  expect(usePhotoStore.getState().error).toContain('b.jpg');
});
