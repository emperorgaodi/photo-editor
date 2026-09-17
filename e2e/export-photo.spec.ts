/**
 * Exporting a photo end to end: open one, open the Export dialog, pick PNG and
 * save — the browser must receive a download named after the source. Runs
 * against the production build in Chromium and WebKit.
 */
import { expect, test, type Page } from '@playwright/test';

/** Generates a small PNG in the page so no binary fixture lives in the repo. */
async function makeTestPng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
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

const canvas = (page: Page) => page.getByRole('img', { name: 'Photo' });

test('exporting a photo downloads a file named after the source', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await makeTestPng(page),
  });
  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');

  await page.getByRole('button', { name: 'Export' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: 'PNG' }).check();

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export' }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe('halves.png');
  await expect(dialog).toBeHidden();
});
