# Developer Guide

This is the single source of truth for the project. It is written so that **any developer or AI model with no prior context** can pick up the next issue and ship it. If you are an AI assistant reading this: read this file fully, then [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) (it overrides issue bodies where they disagree), then `docs/ROADMAP.md`, then pick the lowest-numbered open issue in the current milestone.

## 1. What we are building

A browser-based, non-destructive photo editor in the spirit of Adobe Lightroom.

- **Non-destructive**: the original file is never modified. Every edit is a record in an _edit stack_; the image on screen is re-rendered from `original + edit stack` every time.
- **GPU rendered**: all pixel math runs in WebGL2 fragment shaders, in linear float color space, so sliders update in real time on 24 MP images.
- **Local-first**: no backend. Files and edits live in the browser (IndexedDB / File System Access API). A backend/sync is explicitly out of scope until Milestone 9.

Non-goals (for now): mobile native apps, collaboration, cloud sync, video.

## 2. Stack

| Concern     | Choice                                       | Why                                                                                   |
| ----------- | -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Framework   | React 19 + TypeScript, Vite                  | No SSR needed; Vite is the simplest fast toolchain for a pure client app              |
| Rendering   | WebGL2 (raw, no three.js)                    | Full-screen quad + fragment shaders is all we need; a 3D engine is overhead (ADR-001) |
| State       | Zustand                                      | Tiny, no boilerplate, works outside React (the render loop needs that)                |
| Storage     | IndexedDB via `idb`                          | Blob storage for originals + JSON for edit stacks                                     |
| Styling     | CSS Modules + CSS variables                  | Dark editor UI, no runtime CSS cost                                                   |
| Tests       | Vitest + Testing Library; Playwright for e2e |                                                                                       |
| RAW (M7)    | `libraw-wasm`                                | Never write a demosaicer by hand                                                      |
| AI (M8)     | `onnxruntime-web` + WebGPU/WASM backends     | Run segmentation/denoise models client-side                                           |
| Lint/format | ESLint (typescript-eslint) + Prettier        |                                                                                       |

## 3. Repository layout

```
photo-editor/
  docs/
    DEVELOPER_GUIDE.md   ← you are here
    ROADMAP.md           ← milestones, module breakdown, feature list
    ARCHITECTURE.md      ← pipeline, GPU memory, every EditParams range/default, stores, threading, cross-platform
    adr/                 ← architecture decision records, one per file; 000-template.md
  scripts/
    issues.json          ← the canonical list of GitHub issues
    create-issues.mjs    ← idempotent: creates labels, milestones, issues from issues.json
  src/
    app/                 ← React shell: layout, panels, routing between Library/Develop
    engine/              ← WebGL2 pipeline. NO React imports allowed here.
      shaders/           ← .glsl files, one per pass
      passes/            ← TS wrapper per shader pass
      pipeline.ts        ← orders passes, manages framebuffers
      textures.ts        ← upload/decode/float texture helpers
    edits/               ← edit stack data model, undo/redo, presets, serialization
    library/             ← catalog: import, thumbnails, EXIF, filtering
    io/                  ← decode (JPEG/PNG/HEIC/RAW), export/encode
    ui/                  ← reusable components (Slider, Panel, Histogram…)
    store/               ← Zustand stores
    workers/             ← Web Workers (decode, thumbnails, AI inference)
    ai/                  ← on-device models (onnx) and the natural-language edit assistant (provider adapter)
  e2e/                   ← Playwright tests
```

Rule: `engine/` and `edits/` must stay framework-free and unit-testable. React only lives in `app/` and `ui/`.

## 4. Core data model

```ts
// edits/types.ts
type EditParams = {
  // Basic (M2)
  exposure: number;      // EV, -5..+5
  contrast: number;      // -100..100
  highlights: number;    // -100..100 (M4)
  shadows: number;       // -100..100 (M4)
  whites: number;        // -100..100
  blacks: number;        // -100..100
  temperature: number;   // -100..100 (mapped to Kelvin shift)
  tint: number;          // -100..100
  vibrance: number;      // -100..100
  saturation: number;    // -100..100
  // Detail / effects
  texture: number; clarity: number; dehaze: number;
  sharpenAmount: number; sharpenRadius: number;
  noiseLuma: number; noiseColor: number;
  vignetteAmount: number; vignetteMidpoint: number;
  grainAmount: number;
  // Curves / color (M4)
  toneCurve: CurvePoints;             // rgb + per-channel
  hsl: Record<HueBand, {h: number; s: number; l: number}>;
  colorGrading: { shadows: HS; midtones: HS; highlights: HS; blending: number };
  // Geometry
  crop: { x: number; y: number; w: number; h: number; angle: number } | null;
  flipH: boolean; flipV: boolean;
  // Look / camera (M4, M7)
  look: { kind: 'original' | 'agx' | 'lut'; lutId?: string; strength: number };
  cameraProfileId: string | null;   // DCP or built-in
  demosaic: 'ahd' | 'dht' | 'vng' | 'ppg' | 'dcb' | 'linear';
};

type RetouchSpot = { id: string; kind: 'heal' | 'clone'; dst: {x:number;y:number;r:number}; src: {x:number;y:number}; feather: number; opacity: number };

type Mask =
  | { kind: 'linear'; ... } | { kind: 'radial'; ... }
  | { kind: 'brush'; strokes: Stroke[] }
  | { kind: 'luminance'; range: [number, number]; feather: number }
  | { kind: 'ai-subject' | 'ai-sky'; maskTextureId: string };

type LocalAdjustment = { id: string; mask: Mask; params: Partial<EditParams>; invert: boolean };

type EditState = {
  version: 1;
  global: EditParams;
  locals: LocalAdjustment[];
  retouch: RetouchSpot[];
};

type Version = { id: string; name: string; createdAt: number; edits: EditState }; // Photo.versions[]

type Photo = {
  id: string;             // uuid
  fileName: string;
  blobKey: string;        // IndexedDB key of the original bytes
  width: number; height: number;
  exif: ExifSummary;
  rating: 0|1|2|3|4|5; flag: 'none'|'pick'|'reject';
  edits: EditState;
  history: EditState[];   // for undo; capped at 100
  historyIndex: number;
  updatedAt: number;      // epoch ms
};
```

`DEFAULT_EDITS` is all zeros / null / identity curve. Undo/redo is a snapshot history of `EditState` (immutable — always create a new object, never mutate).

## 5. Render pipeline

Ordered fragment-shader passes on a full-screen quad. Each pass reads the previous pass's framebuffer (ping-pong, `RGBA16F` textures).

1. **decode → linear**: sRGB/RAW input → linear float texture (once per photo, cached). RAW: demosaic (LibRaw, selectable algorithm), which already returns sRGB, so no camera matrix is applied
   1b. **retouch**: heal/clone spots patched into the linear source (cached until spots change)
2. **geometry**: crop, rotate, flip, lens distortion (vertex transform + UV remap, not a pass)
3. **white balance**: temperature/tint as channel multipliers
4. **exposure**: `rgb * 2^exposure`
5. **tone**: highlights/shadows (blurred-luminance guided to avoid halos), whites/blacks, contrast (sigmoid around 0.18 grey)
6. **tone curve**: 256-entry LUT texture per channel
7. **color**: vibrance, saturation, HSL bands, color grading (in OKLCH or HSL — decide in ADR-002)
8. **local adjustments**: for each `LocalAdjustment`, render mask to a texture, re-run passes 3–7 with `params` and mix by mask
9. **detail**: clarity/texture/dehaze (unsharp on a blurred copy), sharpen, noise reduction
10. **effects**: vignette, grain
11. **look**: Original (none) / AgX filmic / 3D LUT
12. **output**: linear → display (sRGB, Display-P3, Adobe RGB on export), dithering, draw to canvas

Performance rules:

- Never re-upload the source texture on slider change. Only re-run passes.
- Each pass declares the `EditParams` keys it reads; on change, re-run only from the first dirty pass (outputs of earlier passes are cached FBOs).
- During a slider drag render a low-res proxy; settle to full preview resolution on release.
- Preview at viewport resolution; full resolution only for export.
- Any pass that needs a blur (5, 9) uses a separable two-pass blur at reduced resolution.

## 6. Coding conventions

- TypeScript strict. No `any` without a comment.
- Immutable updates everywhere in `edits/` and `store/`.
- Functions < 50 lines, files < 400 lines. Split before you exceed.
- Every non-trivial function in `engine/` and `edits/` gets a unit test. Shaders get a "golden pixel" test: render a 4×4 known texture, read back pixels, assert values ±1/255. GPU tests go in `*.gl.test.ts` and run in real headless Chromium (Vitest `gl` project, ADR-003); see `src/engine/engine.gl.test.ts` for the helpers and pattern.
- Name booleans `isX/hasX/canX`. Constants `UPPER_SNAKE`.
- No `console.log` in committed code.
- Commit messages: `type: why` (feat/fix/refactor/docs/test/chore). One commit per verified working unit.
- Do not push to `main` unless the owner says so. Work on a branch named `issue-<n>-<slug>`.

## 7. Workflow for every issue

1. `gh issue view <n>` — read the goal, tasks, and acceptance criteria.
2. Create branch `issue-<n>-<slug>`.
3. Write the failing test first when the issue touches `engine/` or `edits/`.
4. Implement the minimum to pass the acceptance criteria. No extra features.
5. `npm run check` (lint + typecheck + test) must be green.
6. For UI work: run `npm run dev`, verify in the browser at desktop and ~390 px width, attach screenshots to the PR.
7. Open a PR titled `#<n>: <issue title>` with `Closes #<n>`. Do **not** merge; the owner merges.
8. If the issue turned out to need a design decision, write `docs/adr/NNN-title.md` (template in `docs/adr/000-template.md`).

## 8. Commands

```bash
npm install
npm run dev          # Vite dev server
npm run check        # lint + tsc + vitest
npm run test:e2e     # Playwright
npm run build
node scripts/create-issues.mjs   # (re)create labels, milestones, issues from scripts/issues.json — idempotent
```

## 9. How to continue with a different AI model

Paste this into the new session:

> If `HANDOFF.md` exists at the repo root, read it first and follow its resume instructions. Then read `docs/DEVELOPER_GUIDE.md`, `docs/ARCHITECTURE.md` and `docs/ROADMAP.md`. Run `gh issue list --milestone "<current milestone>" --state open` and work on the lowest-numbered issue following section 7 of the guide. Ask me before merging or pushing to main.

`HANDOFF.md` is a local, gitignored snapshot of session state — what is half-done, what is untested, environment quirks — that is not yet worth committing. It is rewritten after every unit of work. It will not exist in a fresh clone; that is expected.

Everything a model needs is in the repo, not in chat history. If you learn something a future model needs, put it in this guide or an ADR — not in a chat.

## 10. Known hard parts (read before touching)

- **Highlights/shadows**: naive luminance masks halo badly. Use a blurred-luminance guide (or guided filter). See the M4 highlights/shadows issue.
- **Color space for HSL/grading**: HSL is cheap but produces ugly hue shifts; OKLCH is better and only slightly more shader code. Decide once in ADR-002.
- **16-bit precision**: `RGBA16F` framebuffers need `EXT_color_buffer_float`. Detect and fall back to `RGBA8` with a warning.
- **Large images on mobile GPUs**: max texture size may be 4096. Downsample for preview, tile for export.
- **RAW**: `libraw-wasm` is ~5 MB; lazy-load it only when a RAW is opened.
- **Memory**: Each 24 MP float texture is ~400 MB. Never hold more than source + 2 ping-pong buffers (+ per-pass caches at proxy resolution only).
- **AI models** (ADR-005): small ONNX files in `public/models/`, registered in `src/ai/models.ts` with their real size and SHA-256 (`public/models/MODELS.md` records source, revision, licence and tensor contracts). To add or replace one: drop the file in, register it, add a row to MODELS.md, keep it under 50 MB and permissively licensed (no non-commercial models), and read its real input/output names from the file rather than trusting a README. `src/ai/models.registry.test.ts` fails if a file or checksum is wrong. **Always check a model in the production build** (`npm run build` + `npx vite preview`): dev hides missing `/ort/` files and runs with a different CSP.
- **AI assistant** (M8): the model never receives the original file — only a ≤512px preview, the current `EditParams`, and a histogram summary. It must return a validated `Partial<EditParams>` diff (structured output), applied as real slider moves with an auto-version and one undo step. Provider goes behind `src/ai/provider.ts`; decided in ADR-006.
