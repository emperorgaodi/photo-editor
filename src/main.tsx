/** Application entry point: mounts the React tree into #root. */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppShell } from '@/app/AppShell';
import { ErrorBoundary } from '@/app/ErrorBoundary';
import { LandingPage } from '@/app/LandingPage';
import '@/app/theme.css';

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
      <AppShell />
    </ErrorBoundary>
  );
}

createRoot(container).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
