/**
 * End-to-end tests against the production build.
 *
 * Built rather than dev-served on purpose: worker bundling and asset hashing only
 * happen in `vite build`, and those are exactly what unit tests cannot see.
 * Chromium and WebKit both run, because the macOS desktop app will use WebKit.
 */
import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const isCi = Boolean(process.env.CI);

// eslint-disable-next-line no-restricted-syntax -- Playwright requires a default export.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCi,
  retries: isCi ? 1 : 0,
  reporter: isCi ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCi,
    timeout: 180_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
