/** Global test setup: jest-dom matchers, DOM cleanup and storage reset per test. */
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

afterEach(() => {
  cleanup();
  // Tests that opt into `@vitest-environment node` have no localStorage.
  if (typeof localStorage !== 'undefined') localStorage.clear();
});
