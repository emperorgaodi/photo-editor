/** The top bar is wider than a phone: everything in it must still be reachable by touch. */
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('Export can be scrolled to and its menu is not cut off', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('lumina_tutorial_seen_develop', '1'));
  await page.goto('/?app');
  await page.locator('input[type="file"][accept*="image/png"]').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  const exportButton = page.getByRole('button', { name: 'Export ▾' });
  await expect(exportButton).toBeEnabled();

  // Scripts can scroll what a finger cannot, so check that the row itself scrolls.
  const row = page.locator('header > div').nth(1);
  await expect(row).toHaveCSS('overflow-x', 'auto');
  await exportButton.tap();
  await page.getByRole('button', { name: 'Export…', exact: true }).tap();

  await expect(page.getByRole('dialog')).toBeInViewport();
});
