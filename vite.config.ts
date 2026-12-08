/**
 * Vite + Vitest configuration.
 *
 * `@/*` resolves to `src/*` so modules never need `../../..` chains.
 * Shader sources are imported as raw strings; the engine compiles them at runtime.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Copies onnxruntime-web's WASM binaries and their `ort-wasm-*.mjs` loader scripts to
 * dist/ort/ so /ort/ works in production (dev serves node_modules directly, which hides a
 * missing file here).
 */
const copyOrtWasm = {
  name: 'copy-ort-wasm',
  writeBundle() {
    const src = path.resolve('node_modules/onnxruntime-web/dist');
    const dest = path.resolve('dist/ort');
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (name.endsWith('.wasm') || /^ort-wasm.*.mjs$/.test(name))
        fs.copyFileSync(path.join(src, name), path.join(dest, name));
    }
  },
};

// The Tauri desktop build must NOT ship a service worker: WebView2 persists the
// precache across launches, so a packaged app keeps serving the old UI even after
// a rebuild. Tauri sets TAURI_ENV_PLATFORM during its beforeBuildCommand; the web
// build (plain `vite build`) leaves it unset and keeps the installable PWA.
const isTauriBuild = !!process.env.TAURI_ENV_PLATFORM;

export default defineConfig({
  plugins: [
    react(),
    copyOrtWasm,
    // Installable, offline-capable app (laptop "Install app" + iPad Add to Home Screen).
    // Omitted for the desktop build — see isTauriBuild above.
    !isTauriBuild &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icons/apple-touch-icon-180.png', 'icons/icon.svg'],
        workbox: {
          // The tfjs/face-api chunk is large and is lazy-loaded from a CDN anyway;
          // don't try to precache oversized bundles.
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        },
        manifest: {
          name: 'photo-editor',
          short_name: 'Photos',
          description: 'Local-first photo editor and culler.',
          theme_color: '#111111',
          background_color: '#111111',
          display: 'standalone',
          start_url: '/',
          icons: [
            { src: 'icons/pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/pwa-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: 'icons/pwa-512-maskable.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  // COOP/COEP headers are required for SharedArrayBuffer (wasm threads, e.g. libraw-wasm).
  server: {
    // Don't watch the Rust build output: its .pdb is locked while Tauri builds,
    // and chokidar crashes the dev server with EBUSY when it tries to watch it.
    watch: { ignored: ['**/src-tauri/target/**'] },
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      // Dev server allows 'unsafe-inline' scripts because vitest browser mode
      // injects inline test orchestration scripts into the iframe.
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com ws://localhost:*; worker-src 'self' blob:; font-src 'self'; frame-ancestors 'self';",
      'X-Content-Type-Options': 'nosniff',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      // Production build: stricter CSP (no inline scripts needed, no vitest).
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://api.anthropic.com; worker-src 'self' blob:; font-src 'self'; frame-ancestors 'none';",
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Split heavy deps into separate cacheable chunks so the main bundle stays small.
        manualChunks(id) {
          if (id.includes('onnxruntime-web')) return 'vendor-onnx';
          if (id.includes('@vladmandic/face-api')) return 'vendor-face';
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('ag-psd') || id.includes('utif') || id.includes('libraw-wasm'))
            return 'vendor-io';
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom'))
            return 'vendor-react';
        },
      },
    },
  },
  // App workers are ES module workers; ES format is required once the PWA plugin
  // turns on code-splitting (the default 'iife' is incompatible).
  worker: { format: 'es' },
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
          exclude: ['src/**/*.gl.test.ts', 'src/**/*.browser.test.{ts,tsx}'],
        },
      },
      {
        extends: true,
        // Pre-bundle React with the testing library in one pass. Otherwise the
        // browser runner can load two React copies and hooks see a null dispatcher.
        optimizeDeps: {
          include: [
            'react',
            'react-dom',
            'react-dom/client',
            'react/jsx-dev-runtime',
            '@testing-library/react',
          ],
        },
        test: {
          name: 'gl',
          // GPU tests, plus DOM tests that need real layout and pointer events.
          include: ['src/**/*.gl.test.ts', 'src/**/*.browser.test.{ts,tsx}'],
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
});
