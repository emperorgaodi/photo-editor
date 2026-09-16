/**
 * Vite + Vitest configuration.
 *
 * `@/*` resolves to `src/*` so modules never need `../../..` chains.
 * Shader sources are imported as raw strings; the engine compiles them at runtime.
 */
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/main.tsx'],
    },
    // Two projects: jsdom/Node for ordinary logic, and real headless Chromium for
    // anything that needs WebGL2 (`*.gl.test.ts`). See docs/adr/003.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'jsdom',
          setupFiles: ['./vitest.setup.ts'],
          include: ['src/**/*.test.{ts,tsx}'],
          exclude: ['src/**/*.gl.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'gl',
          include: ['src/**/*.gl.test.ts'],
          browser: {
            enabled: true,
            provider: 'playwright',
            headless: true,
            screenshotFailures: false,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
