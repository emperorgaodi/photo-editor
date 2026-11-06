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

const canvas = (page: Page) => page.getByRole('img', { name: 'Photo', exact: true });

test('exporting a photo downloads a file named after the source', async ({ page }) => {
  // Skip the first-visit tutorial dialogs so they don't cover the editor.
  await page.addInitScript(() => {
    for (const m of ['library', 'cull', 'develop'])
      localStorage.setItem(`lumina_tutorial_seen_${m}`, '1');
  });
  await page.goto('/?app');
  await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({
    name: 'halves.png',
    mimeType: 'image/png',
    buffer: await makeTestPng(page),
  });
  await expect(canvas(page)).toHaveAttribute('data-has-image', 'true');
  // The photo draws before its saved edits and name finish loading; wait for the open to complete.
  await expect(page.getByText('Opening halves.png…')).toBeHidden();

  await page.getByRole('button', { name: 'Export ▾' }).click();
  await page.getByRole('button', { name: 'Export…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export One File' });
  await expect(dialog).toBeVisible();
  await dialog.locator('select', { has: page.locator('option[value="png"]') }).selectOption('png');

  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe('halves.png');
  await expect(dialog).toBeHidden();
});
