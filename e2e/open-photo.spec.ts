/**
 * Opening a photo end to end: file picker and drag-and-drop, through the real
 * worker, GPU upload and render, in the production build.
 */
import { expect, test, type Page } from '@playwright/test';
import { makeDng } from '../src/io/testDng';

/**
 * Generates a PNG in the page (red left half, blue right half) so no binary
 * fixture has to live in the repo.
 */
async function makeTestPng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    // A DOM canvas rather than OffscreenCanvas: Playwright's WebKit on Windows lacks the latter.
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas unavailable');
    context.fillStyle = '#e02020';
    context.fillRect(0, 0, 32, 48);
    context.fillStyle = '#2040e0';
    context.fillRect(32, 0, 32, 48);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG encoding failed');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  });
  return Buffer.from(base64, 'base64');
}

const canvas = (page: Page) => page.getByRole('img', { name: 'Photo', exact: true });
const openButton = (page: Page) => page.getByRole('button', { name: 'Open photo…' });
// The editor has several file inputs (presets, camera profiles); this is the photo one.
const photoInput = (page: Page) => page.locator('input[type="file"][accept*="image/png"]');

/** How many files the library has saved; saving runs in the background after opening. */
const storedFileCount = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('photo-editor');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const count = open.result.transaction('blobs').objectStore('blobs').count();
          count.onsuccess = () => {
            open.result.close();
            resolve(count.result);
          };
        };
      }),
  );

test.beforeEach(async ({ page }) => {
  // Skip the first-visit tutorial dialogs so they don't cover the editor.
  await page.addInitScript(() => {
    for (const m of ['library', 'cull', 'develop'])
      localStorage.setItem(`lumina_tutorial_seen_${m}`, '1');
  });
  await page.goto('/?app');
  // The editor chunk is lazy-loaded; a cold first load (notably WebKit) can exceed the 5s default.
  await expect(openButton(page)).toBeVisible({ timeout: 15_000 });
});

test('opening a photo with the file picker renders it on the canvas', async ({ page }) => {
  const before = await canvas(page).screenshot();

  await photoInput(page).setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await makeTestPng(page),
  });

  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');
  await expect(openButton(page)).toBeHidden();
  await expect.poll(async () => (await canvas(page).screenshot()).equals(before)).toBe(false);
});

// Needs the production build: LibRaw's worker breaks under a too strict security policy.
test('a camera RAW photo opens', async ({ page }) => {
  await photoInput(page).setInputFiles({
    name: 'photo.dng',
    mimeType: 'image/x-adobe-dng',
    buffer: Buffer.from(makeDng([0.5, 0.2, 0.1])),
  });

  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true', { timeout: 15_000 });
});

// WebKit runs this like a private window, where it cannot store a Blob.
test('the open photo is still there after a reload', async ({ page }) => {
  await photoInput(page).setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await makeTestPng(page),
  });
  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');
  await expect.poll(() => storedFileCount(page)).toBeGreaterThan(0);

  await page.reload();

  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');
});

test('dropping a photo anywhere on the app opens it', async ({ page }) => {
  const png = await makeTestPng(page);
  const dataTransfer = await page.evaluateHandle(
    (bytes) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], 'dropped.png', { type: 'image/png' }));
      return transfer;
    },
    [...png],
  );

  await page.dispatchEvent('body', 'dragenter', { dataTransfer });
  await page.dispatchEvent('body', 'dragover', { dataTransfer });
  await page.dispatchEvent('body', 'drop', { dataTransfer });

  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');
});

test('an unsupported file shows an error naming it and keeps the empty state', async ({ page }) => {
  await photoInput(page).setInputFiles({
    name: 'notes.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('definitely not a jpeg'),
  });

  await expect(page.getByRole('alert')).toContainText('notes.jpg');
  await expect(canvas(page)).toHaveAttribute('data-has-image', 'false');

  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
});
