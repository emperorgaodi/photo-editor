/** Global test setup: jest-dom matchers, DOM cleanup and storage reset per test. */
import { afterEach } from 'vitest';

// Only component tests run in jsdom; loading React and jest-dom for the rest is most of
// what they would cost.
if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  const { cleanup } = await import('@testing-library/react');
  afterEach(cleanup);
}

afterEach(() => {
  if (typeof localStorage !== 'undefined') localStorage.clear();
});
