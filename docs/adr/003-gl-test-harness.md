# ADR-003: Test shaders in real headless Chromium via Vitest browser mode

**Status:** accepted
**Date:** 2026-09-16
**Issue:** #7

## Context

Every adjustment is a fragment shader, and the guide requires a golden-pixel test for each: render a known texture, read the pixels back, compare. Unit tests run in jsdom, which has no WebGL at all. We need a real WebGL2 implementation in the test runner, locally on Windows and in Linux CI.

## Decision

Use **Vitest browser mode with the Playwright provider and headless Chromium**. GPU tests live in `*.gl.test.ts` and run in a separate Vitest project named `gl`; everything else stays in the `unit` project (Node, or jsdom via `// @vitest-environment jsdom`). `npm run test` runs both. CI installs Chromium with `npx playwright install --with-deps chromium`.

## Alternatives considered

- **`gl` (headless-gl) npm package** — WebGL **1** only. Our shaders are GLSL ES 3.00 (`#version 300 es`), use `gl_VertexID`, and render to `RGBA16F`; none of that exists in WebGL 1. Rejected.
- **Playwright end-to-end tests only** — would work, but pixel checks then go through page scripts with poor assertion ergonomics and slow feedback. Kept for user flows (#10), not for per-pass maths.
- **Mocking WebGL** — tests would verify our calls, not what the GPU draws. The bugs worth catching (row order, precision, clamping) would all pass.

## Consequences

- Tests exercise a real driver. Headless Chromium on CI renders through SwiftShader (software GL), so results may differ slightly from real GPUs — assertions use the ±1/255 tolerance from the acceptance criteria.
- Adds ~115 MB (Chromium) to local setup and a browser install step to CI.
- Chromium only for now. WebKit GL coverage is a follow-up once Playwright's WebKit WebGL2 support on Linux CI is confirmed adequate (ARCHITECTURE §11).
