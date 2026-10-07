/** Application entry point: mounts the React tree into #root. */
import { StrictMode, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { LandingPage } from '@/app/LandingPage';
import '@/app/theme.css';

// Lazy-load AppShell so the heavy editor chunk doesn't block LandingPage paint.
const AppShell = lazy(() =>
  import('@/app/AppShell').then((m) => ({ default: m.AppShell })),
);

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

// Fade out the HTML splash once React has painted.
requestAnimationFrame(() => {
  const splash = document.getElementById('splash');
  if (splash) {
    splash.style.opacity = '0';
    splash.style.transition = 'opacity 0.3s ease';
    setTimeout(() => splash.remove(), 300);
  }
});
