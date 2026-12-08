/** Application entry point: mounts the React tree into #root. */
import { StrictMode, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { LandingPage } from '@/app/LandingPage';
import '@/app/theme.css';

// Lazy-load AppShell so the heavy editor chunk doesn't block LandingPage paint.
const AppShell = lazy(() => import('@/app/AppShell').then((m) => ({ default: m.AppShell })));

const container = document.getElementById('root');
if (!container) {
  throw new Error('Mount point #root is missing from index.html');
}

function Root() {
  const [inApp, setInApp] = useState(() => new URLSearchParams(location.search).has('app'));

  function enterApp() {
    history.pushState(null, '', '?app');
    setInApp(true);
  }

  if (!inApp) return <LandingPage onEnter={enterApp} />;
  return (
    <ErrorBoundary>
      <Suspense fallback={null}>
        <AppShell />
      </Suspense>
    </ErrorBoundary>
  );
}

const root = createRoot(container);
root.render(
  <StrictMode>
    <Root />
  </StrictMode>,
);

// A desktop (Tauri) build before the service worker was dropped left one
// registered in the webview, which keeps serving a stale JS bundle so new builds
// never take effect. The desktop build ships no SW, so tear down any survivor
// (unregister + clear its caches) and reload once onto the fresh assets.
const isTauri = 'isTauri' in window || '__TAURI_INTERNALS__' in window;
if (isTauri && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.getRegistrations().then(async (regs) => {
    if (regs.length === 0) return;
    await Promise.all(regs.map((r) => r.unregister()));
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    location.reload();
  });
}

// Fade out the HTML splash once React has painted.
requestAnimationFrame(() => {
  const splash = document.getElementById('splash');
  if (splash) {
    splash.style.opacity = '0';
    splash.style.transition = 'opacity 0.3s ease';
    setTimeout(() => splash.remove(), 300);
  }
});
