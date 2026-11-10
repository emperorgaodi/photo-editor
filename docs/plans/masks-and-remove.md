# Plan: mask refinement, depth mask, AI models, generative remove

Status: planned, nothing implemented. Written 2026-11-10 against `main` @ `a1b639a`.
Goal: close the gaps vs Lightroom for **Masks** (Feather/Edge refinement, depth mask, AI models not
bundled) and **Retouch** (no generative remove).

This file is written so a smaller model can implement it **one issue at a time**. Do them in
order. Each issue ends with its own commit. Never `git push`.

---

## 0. Read this first (implementing model)

### Rules from the repo owner (they apply to every issue)

- Read `HANDOFF.md` and the issue before touching code; check claims against the actual files.
- **Never `git push`.** Commit once per finished, verified issue. Message = plain sentences saying
  _why_, then the trailer `Co-Authored-By: <your model name> <noreply@anthropic.com>`.
- Touch only the files the issue names. No drive-by refactors. When fixing logic in a UI file, do
  not change its markup/classNames/styling beyond what the issue requires.
- **User-facing wording and visual choices are the owner's.** Every label/icon/message you add is
  a _draft placeholder_: use it, but list every new string in your final summary so the owner can
  approve or change it. Do not redesign layouts.
- After any visible UI change: run the dev server (`preview_start` name `photo-editor-dev`), open
  the page at desktop **and ~390px** width, take screenshots, and show them.
- A hook ("GateGuard") blocks the **first edit/creation of each file** until you state: who imports
  it, what public API changes, any data format, and the owner's instruction verbatim. Do that, then
  retry the same edit.
- No `console.log` in app code (lint rule). Test files that print tables may use
  `/* eslint-disable no-console -- reason */` at the top (see `calibration.gl.test.ts`).
- Never put a raw NUL byte or a doubled backslash through the shell; for scripted edits build
  characters with `String.fromCharCode`.

### Checks to run before every commit

```bash
npx tsc --noEmit
npx eslint src e2e
npx prettier --check --end-of-line auto "src/**/*.{ts,tsx,css}" "e2e/**/*.ts"
npx vitest run                       # all unit + GPU tests; add --reporter=verbose to see console output
npm run build                        # when you changed config/shaders
```

GPU tests (`*.gl.test.ts`) run in real headless Chromium and look like
`src/engine/hsl.gl.test.ts` / `src/engine/calibration.gl.test.ts` — copy their setup.

### Stop and ask the owner before you

- **download any file** (state filename, source URL, size — issue 7 is built around this),
- change CSP / security headers, add a dependency, or bump a DB version beyond what an issue says,
- change what an existing slider does to already-saved edits.

### Verified facts about the current code (as of this plan)

- The **Subject / Sky mask buttons create an empty mask.** `src/app/MasksPanel.tsx:39-47` →
  `addLocal(kind)` → `defaultAiMask()` (`src/edits/mask.ts:287`) = a 1×1 zero-coverage `Float32Array`.
  `skyCoverage()` / `subjectCoverage()` in `src/edits/autoMask.ts` and `aiMask()` / `aiDenoise()` in
  `src/ai/` are **never called** from the app. (Older notes saying auto-mask was wired are wrong.)
- AI masks are **not persisted**: `validateMask` (`src/edits/migrate.ts:157-206`) has no
  `subject`/`sky` branch, so such locals are dropped on load, and a `Float32Array` doesn't survive JSON.
- No `public/models/` folder. `.onnx` is not in the PWA precache. `src/ai/inferenceWorker.ts` is
  misnamed: inference runs on the **main thread**; it tries `['webgpu','wasm']`.
- Mask kinds: `linear radial luminance colorRange brush subject sky` (`mask.ts:113`). Per-kind
  `feather` exists on radial/luminance/colorRange/brush only. Locals composite in
  `composeEdited` (`src/engine/renderer.ts:693`) via `renderMaskInto` (`:621`) → `mask_combine.frag`
  → `mix_mask.frag` (coverage is read from the **`.r` channel**).
- `createTexture` formats: only `'rgba8' | 'rgba16f' | 'r32f'` (`src/engine/texture.ts:14`).
- Job kinds: `'import' | 'thumbnail' | 'export' | 'ai' | 'fill'` (`src/store/jobStore.ts:12`).
- Content-aware fill = CPU PatchMatch (`src/edits/inpaint.ts`, worker via `inpaintClient.ts`).
  `fillRegion` (`src/app/contentAwareFill.ts`) returns a **full-frame PNG** per click, stored as
  `RasterPatch {id, blob}` (`src/edits/patch.ts`), composited by `src/app/patchCompositor.ts`.
  Trigger: `handleFillAt`, `src/app/AppShell.tsx:336`.
- IndexedDB: `DB_VERSION = 3` in `src/library/db.ts:22`; photo deletion is `deletePhotoRecord` (`:228`).
- Photo id = `photoIdFor(file)`; the current id is a module variable in `src/app/editPersistence.ts:37`
  with no getter.

---

## 1. Decisions (defaults — the owner may override before work starts)

| #   | Decision          | Default                                                                                                                                                                                                         |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Where models live | **Commit small models to `public/models/`** (each < 50 MB, ~52 MB total). Same origin → no CSP/CORS change, offline via runtime cache. Rejected: Hugging Face at runtime (needs CSP + CORS/CORP work), Git LFS. |
| D2  | Models            | Subject: **U²-Netp** (~4.7 MB, Apache-2.0). Depth: **Depth Anything V2 _Small_** q4f16 (~19 MB, Apache-2.0; Base/Large are **non-commercial — never use**). Remove: **MI-GAN** (~28 MB, MIT).                   |
| D3  | Sky               | **No model.** Keep the existing heuristic `skyCoverage()` (no small permissive sky model exists).                                                                                                               |
| D4  | AI/depth data     | Analysis maps are computed once per photo, stored as 8-bit maps in a new IndexedDB store; a mask only says "use the subject/sky/depth map". Rejected: embedding `Float32Array`s in edit JSON.                   |
| D5  | Feather/Edge      | One global "refine" (feather + edge) applied to the **final combined coverage** of a local, so it works for every mask kind.                                                                                    |
| D6  | Out of scope      | AI denoise model, AI sky model, BiRefNet/LaMa/RMBG (too big or non-commercial), Lightroom-exact algorithms.                                                                                                     |

## 2. Issue order and dependencies

```
1 analysis store ──┐
2 mask data model ─┼─► 3 renderer analysis masks ─► 4 analyse flow (sky+subject heuristic) ─► 5 feather/edge
                   │
6 model manager ───┴─► 7 [ASK] add models ─► 8 subject (U²-Netp) ─► 9 depth mask
                                          └─► 11 inpaint (MI-GAN) ─► 12 remove tool UI
10 cropped patches ───────────────────────────► 11
13 docs + final verification
```

Difficulty: S small, M medium, L needs care (write the test first). Issues **3, 5 (shader), 11** are
the hardest — if you get stuck, stop and report instead of guessing.

---

## Issue 1 — Analysis-map store (IndexedDB v4) `S`

**Why:** subject/sky/depth results must survive reload without bloating edit JSON.
**Files:** `src/library/db.ts`, `src/library/db.test.ts` (follow its existing setup).
**Do:**

1. `DB_VERSION` 3 → 4; in `upgrade`, `if (oldVersion < 4) db.createObjectStore('analysisMaps')`; add the store to the `LibrarySchema` type.
2. Export:
   ```ts
   export type AnalysisKind = 'subject' | 'sky' | 'depth';
   export interface AnalysisMap {
     width: number; height: number;
     /** 0..255, row-major, top-left first */
     data: Uint8Array;
     /** which model/heuristic produced it, e.g. 'u2netp', 'heuristic', 'depth-anything-v2-small' */
     modelId: string;
   }
   putAnalysisMap(photoId: string, kind: AnalysisKind, map: AnalysisMap): Promise<void>
   getAnalysisMap(photoId: string, kind: AnalysisKind): Promise<AnalysisMap | undefined>
   deleteAnalysisMaps(photoId: string): Promise<void>
   ```
   Key = `` `${photoId}::${kind}` `` (**not** NUL-separated).
3. Call `deleteAnalysisMaps(id)` inside `deletePhotoRecord` (`db.ts:228`).
   **Accept:** put/get round-trips bytes exactly; get of a missing key → `undefined`; deleting a photo removes its maps; an existing v3 database upgrades without losing photos.
   **Don't:** touch the Supabase sync (`src/sync/`) — maps are local-only and re-computable.

## Issue 2 — Mask data model: reference-only AI masks + DepthMask `M`

**Why:** removes the un-persistable `Float32Array` and adds the depth kind.
**Files:** `src/edits/mask.ts`, `src/edits/migrate.ts`, `src/app/MasksPanel.tsx` (only the `Record<MaskKind,…>` tables so it compiles), tests `src/edits/mask.test.ts`, `src/edits/migrate.test.ts`, `src/engine/mask.gl.test.ts`, `src/engine/locals.gl.test.ts` (whichever construct `AiMask`).
**Do:**

1. `mask.ts`:
   ```ts
   export interface AiMask {
     kind: 'subject' | 'sky';
   } // pixels live in the analysis store
   export interface DepthMask {
     kind: 'depth';
     /** [near, far] in 0..1 where 0 = nearest, 1 = farthest */
     range: [number, number];
     feather: number; // 0..1
   }
   ```
   Add `DepthMask` to the `Mask` union; `defaultDepthMask()` = `{kind:'depth', range:[0,0.5], feather:0.15}`; `defaultAiMask(kind)` = `{ kind }`; extend `defaultMask()`.
   `maskCoverage()` (`mask.ts:247`, the CPU twin): for `subject|sky|depth` return `0` with a one-line comment "image-driven; GPU only".
2. `migrate.ts` `validateMask`: add branches — `subject`/`sky` → `{kind}`; `depth` → clamp `range` into 0..1 with `lo ≤ hi` and `feather` into 0..1 (copy the `luminance` branch's style). Old stored AI masks never existed, so no version bump.
3. Fix every TypeScript error this creates (`tsc` lists them). In `MasksPanel.tsx` add `depth` entries to `KIND_LABEL` (`'Depth'`) and `KIND_ICON`, but **do not** add it to `CREATE_KINDS` yet (issue 9).
   **Accept:** `tsc` clean; round-trip test: `validateLocals` keeps `{kind:'subject'}`, `{kind:'sky'}`, and a depth mask (out-of-range values clamped); a stored mask with junk extra fields comes back clean.

## Issue 3 — Renderer: analysis textures, geometry-aware masks, depth shader `L`

**Why:** AI/depth maps are computed on the _uncropped source_; masks are rendered in _output_ space. The map must go through the same geometry (crop/rotate/flip) as the photo or masks will misalign after a crop.
**Files:** `src/engine/renderer.ts`, `src/engine/passes.ts`, `src/engine/shaders/index.ts`, new `src/engine/shaders/mask_depth.frag`, `src/engine/shaders/mask_ai.frag`, new test `src/engine/analysisMask.gl.test.ts`.
**Write the GL test first** (copy `locals.gl.test.ts` / `mask.gl.test.ts` set-up):
(a) subject map = left half 255, right half 0 → coverage left≈1/right≈0;
(b) same map with `rotate90` geometry → coverage rotates with the image;
(c) depth mask range `[0.4,0.6]`, feather 0 on a horizontal ramp map → only the middle band covered;
(d) a `subject` mask with **no map set** → coverage 0 everywhere.
**Do:**

1. `Renderer.setAnalysisMap(kind: AnalysisKind, map: AnalysisMap | null): void` — uploads **once** as an `'rgba8'` texture (value copied to R,G,B,A; filter `linear`; no float-linear extension needed), stored in the GPU resources keyed by kind. Free all of them in `setImage()`, `dispose()` and context-restore (find where other per-image resources are freed and mirror it). Document that the caller must call it again after `setImage`.
2. `renderMaskInto(...)` currently has no geometry. Pass `options.geometry` and the analysis textures from `composeEdited` (`renderer.ts:759` and `:765` call sites). For `subject|sky|depth`:
   - get the map texture for `mask.kind`; if none → clear `target` to 0 and return;
   - if `geometrySteps(resources.passes, geometry)` is non-empty, run its first step on the map texture into a temp render target the size of `target`, and use that as the sampled texture (see `src/engine/guideTexture.ts:73-77` for the exact `pass.run(texture, rt, uniforms, extraTextures)` call); otherwise sample the map directly;
   - `subject|sky` → `passes.maskAi` (shader unchanged except it now reads an RGBA8 `.r`; remove the R32F wording);
   - `depth` → new `passes.maskDepth` with uniforms `u_range`, `u_feather`.
3. `mask_depth.frag`: read `.r` of `u_depth`; copy the **feather convention of `mask_luminance.frag`** (read it first) so Depth and Luma feel the same.
4. Register `maskDepth` in `passes.ts` (next to `maskAi`) and `shaders/index.ts`.
5. Delete the per-frame `createTexture`/`deleteTexture` for AI masks (`renderer.ts:665-678`).
   **Accept:** the 4 GL tests pass; existing `mask.gl.test.ts`, `locals.gl.test.ts`, `renderer.gl.test.ts` still pass; no per-frame texture upload for analysis masks.
   **Don't:** change the brush/luminance/colour mask code paths.

## Issue 4 — Analyse flow; make Sky and Subject buttons work (no model yet) `M`

**Why:** today they select nothing. Sky works properly with the existing heuristic; Subject gets the heuristic until issue 8 swaps in the model.
**Files:** new `src/app/analysis.ts` (+ `analysis.test.ts`), `src/app/editPersistence.ts` (export `getCurrentPhotoId()`), `src/app/MasksPanel.tsx`, `src/app/AppShell.tsx` (one effect), `src/store/jobStore.ts` only if needed.
**Do:**

1. `getCurrentPhotoId(): string | null` in `editPersistence.ts` (returns the module variable).
2. `analysis.ts`:
   - `readAnalysisSource(renderer)`: `renderer.readImage()` with **no arguments** (= untouched photo, no geometry), downscale to ≤512 on the long edge with a canvas (same approach as `readSource` in `src/app/PrintDialog.tsx`) → `{data: Uint8ClampedArray RGBA, width, height}`.
   - `toAnalysisMap(coverage: Float32Array, w, h, modelId): AnalysisMap` — clamp ×255, round.
   - `analyse(kind, renderer)`: gets photo id; computes coverage (`sky` → `skyCoverage`, `subject` → `subjectCoverage`, both from `src/edits/autoMask.ts`; `depth` → throws "not available yet" until issue 9); `putAnalysisMap`; `renderer.setAnalysisMap`; returns when done. Wrap in a job: `useJobStore.getState().start({ kind: 'ai', label: 'Analysing' })` → `finish(id,'done'|'error', msg)`.
   - `loadAnalysisMaps(renderer)`: for each kind read from IndexedDB and `setAnalysisMap`.
   - `ensureAnalysis(kind, renderer)`: if `getAnalysisMap` has it → `setAnalysisMap` only; else `analyse`.
3. `AppShell.tsx`: `useEffect(() => { if (renderer && fileName) void loadAnalysisMaps(renderer); }, [renderer, fileName])` — after a photo opens (`setImage` frees the old maps).
4. `MasksPanel.tsx` `createMask()` (`:103`): after `addLocal(kind)`, if kind is `subject|sky`, `void ensureAnalysis(kind, renderer)` — find how `MasksPanel` can reach the renderer (props from `AppShell` where it is mounted; follow how `BasicPanel` receives `renderer`). On error show the message with the existing `panelNote` style (draft copy).
   **Accept (manual, with screenshots):** open a photo with sky → Sky mask selects the sky; Subject selects a centre subject roughly; reload the page → mask still works (maps persisted + masks validated); crop/rotate the photo → mask follows it; switching photos shows no stale mask.
   **Unit tests:** `toAnalysisMap` clamping/rounding; downscale dimension math.

## Issue 5 — Feather + Edge refinement for every mask `L`

**Why:** Lightroom Classic 15.5 added these; ours only has per-kind feather on some kinds.
**Data:** `LocalAdjustment.refine?: { feather: number /*0..1*/; edge: number /*-1..1*/ }` in `src/edits/mask.ts`; clamp in `validateLocals` (`migrate.ts:209`); `setLocalRefine(id, patch)` in `src/store/editStore.ts` (copy `setLocalMask` at `:242`, same history behaviour).
**Renderer** (`composeEdited`, just before the `mixMask` run at `renderer.ts:775`): `coverage = refineCoverage(...)` when `local.refine` is set and not both zero (**skip the pass entirely when feather=0 and edge=0 → exact identity**).

- blur: reuse `passes.blur` (reads `.r`, writes `vec4(vec3(sum),1)`): H then V, per-tap spacing `feather * 0.01` (+ a small floor `0.002` if `edge ≠ 0`, so a hard 0/1 mask has a gradient to move).
- edge: new `src/engine/shaders/mask_refine.frag`, `u_edge ∈ [-1,1]`, moves the 0.5 contour of the blurred coverage:
  ```glsl
  float t  = 0.5 - 0.4 * u_edge;            // +edge grows, −edge shrinks
  float h  = 0.25 * (1.0 - 0.5 * abs(u_edge));
  float lo = clamp(t - h, 0.001, 0.97);
  float hi = clamp(t + h, lo + 0.02, 0.999);
  float c  = smoothstep(lo, hi, texture(u_input, v_uv).r);
  outColor = vec4(c, c, c, c);
  ```
  (tune constants only if the tests below fail).
- allocate the two extra render targets only when some local has `refine`; free in the `finally`.
  **Write GL tests first** (`src/engine/maskRefine.gl.test.ts`): (a) no refine = byte-identical to today; (b) feather widens the 10%–90% transition of a hard edge, monotonically; (c) edge +1 increases covered area, edge −1 decreases it, monotonic; (d) works on a `brush`, a `radial` and a `subject` mask; (e) works on a local with a subtract component (refine applies to the combined result).
  **UI** (`src/app/MasksPanel.tsx`, one small group under the mask editor, shown for the selected local — not per component): two `Slider`s (look at how other sliders in this file are built): "Feather" 0–100 → 0..1 and "Edge" −100–100 → −1..1; commit on release (`commit('Mask feather')` / `commit('Mask edge')` pattern used elsewhere in the file). Draft labels.
  **Accept:** tests pass; sliders change the on-canvas result live; undo/redo restores; saved/restored edits keep `refine`; desktop + 390px screenshots.

## Issue 6 — Model manager, runtime cache, off-main-thread WASM `M`

**Why:** one place that fetches a model once, verifies it, caches it, and reports progress.
**Files:** new `src/ai/models.ts` (+ `models.test.ts`), `src/ai/inferenceWorker.ts` (+ its test), `src/ai/aiMask.ts` / `aiDenoise.ts` (use ids), `vite.config.ts` (runtime cache only).
**Do:**

1. `models.ts`:
   ```ts
   export interface ModelSpec {
     id: string;
     file: string;
     sizeBytes: number;
     sha256: string;
     license: string;
   }
   export const MODELS: Record<string, ModelSpec> = {}; // filled in issue 7
   export class ModelNotAvailableError extends Error {} // reuse/move the one in aiMask.ts
   export class ModelIntegrityError extends Error {}
   export async function ensureModel(
     id: string,
     onProgress?: (done: number, total: number) => void,
   ): Promise<Uint8Array>;
   ```
   `ensureModel`: unknown id / 404 / network error → `ModelNotAvailableError`; stream the body to report progress; verify `sha256` with `crypto.subtle.digest` (skip only if the spec's hash is empty during development) → `ModelIntegrityError` on mismatch; cache the verified bytes in Cache Storage `lumina-models-v1` and read from there next time.
2. `inferenceWorker.ts`: `runInference(modelId, feeds)` builds the session from `ensureModel(modelId)` bytes (`ort.InferenceSession.create(bytes, …)`), keeps the per-id session cache; set `ort.env.wasm.proxy = true` so WASM inference runs in ORT's own worker instead of freezing the UI (check it still works with the repo's COOP/COEP headers; if it breaks, revert that one line and note it).
3. `vite.config.ts`: add a Workbox `runtimeCaching` rule for `/models/*.onnx` (CacheFirst). Do **not** add `.onnx` to precache.
4. **CSP check** (don't edit unless needed): `npm run build && npx vite preview`, create a session in the browser, read the console. Only if you see a CSP error mentioning WebAssembly, add `'wasm-unsafe-eval'` to `script-src` in `index.html`, the `server`/`preview` headers in `vite.config.ts` and `vercel.json` — and **tell the owner**.
   **Accept:** unit tests with mocked `fetch`/`crypto` for: progress callback, sha mismatch → `ModelIntegrityError`, 404 → `ModelNotAvailableError`, second call served from cache (no second fetch). Existing `inferenceWorker.test.ts` updated and green.

## Issue 7 — Add the model files `M` **STOP: ask the owner for permission first**

**Why:** the models don't exist in the repo.
**Ask the owner (use `AskUserQuestion`), listing each file's name, source, size, licence.** Candidates from research — **exact filenames/URLs were not opened by a browser; confirm each via the Hugging Face API (`https://huggingface.co/api/models/<repo>`, field `siblings` and `lfs.sha256`) before asking:**

| Use     | Repo                                     | File (expected)                                                                                  | ≈ Size | Licence                  |
| ------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ | ------------------------ |
| Subject | `edgetools/u2netp`                       | `u2netp.onnx`                                                                                    | 4.7 MB | Apache-2.0 (U²-Net)      |
| Depth   | `onnx-community/depth-anything-v2-small` | `onnx/model_q4f16.onnx` (fallback `model_quantized.onnx`/int8 ≈ 26 MB if q4f16 fails in ORT-web) | 19 MB  | Apache-2.0 (Small only!) |
| Remove  | `andraniksargsyan/migan`                 | `migan_pipeline_v2.onnx`                                                                         | 28 MB  | MIT (Picsart MI-GAN)     |

**Do (only after permission):**

1. `curl -L -o public/models/<file> <resolve URL>` for each; check size; compute `sha256sum`; compare with the API's LFS sha256 (MI-GAN's page shows a "suspicious file" flag — that is the usual pickle scan; the hash match is what matters).
2. Confirm each model **loads in the browser** and print `session.inputNames` / `outputNames` (and shapes via Netron or `python -c "import onnx"` if available). **Do not trust the research for tensor names or normalisation** — write the verified contract (names, shapes, dtype, normalisation, output meaning) as a comment above each entry in `MODELS` and fill `sizeBytes` + `sha256`.
3. Add `public/models/MODELS.md` (file, source URL, licence, sha256, size, date) and keep each licence's attribution text (Apache-2.0 requires it).
   **Accept:** files present (check `git check-ignore -v public/models/*.onnx` prints nothing), `ensureModel('u2netp')` etc. succeed in the dev server, registry has real hashes. **Never** add LaMa, RMBG, BiRefNet, or any model over 50 MB or with a non-commercial licence.

## Issue 8 — Subject mask with U²-Netp (heuristic fallback) `M`

**Files:** `src/ai/aiMask.ts` (+ new `aiMask.test.ts`), `src/app/analysis.ts`.
**Do:**

1. Rewrite `aiMask()` to the **verified** contract from issue 7 (expected: resize to 320×320 with a canvas bilinear resize — not nearest; per-channel `(x/255 − mean)/std` with ImageNet mean `[0.485,0.456,0.406]`, std `[0.229,0.224,0.225]`, CHW; use the final output (`d0`); if values fall outside 0..1 apply a sigmoid; then min-max normalise; bilinear-upsample to the analysis size).
2. `analyse('subject')`: try `aiMask` → on `ModelNotAvailableError` fall back to `subjectCoverage` and tell the user ("Using basic detection", draft). Store `modelId` `'u2netp'` or `'heuristic'` so a later model upgrade can recompute.
3. `sky` stays heuristic (D3).
   **Accept:** unit test with a mocked `runInference` checks normalisation numbers, output size, min-max, and the fallback path; manual: on a portrait/product photo the subject mask is visibly better than the heuristic (screenshots, before/after).

## Issue 9 — Depth mask (model + UI) `M`

**Files:** new `src/ai/aiDepth.ts` (+ test), `src/app/analysis.ts`, `src/app/MasksPanel.tsx`, `src/app/MasksPanel.module.css` only if a new class is unavoidable.
**Do:**

1. `estimateDepth(rgba, w, h): AnalysisMap` — verified contract from issue 7 (expected: ImageNet normalisation, side a multiple of 14 e.g. 518). The model outputs _relative inverse depth_ (larger = nearer). Normalise per image: `d = 1 − (v − min)/(max − min)` so **0 = nearest, 1 = farthest** (matches `DepthMask.range`); upsample to the analysis size; `modelId: 'depth-anything-v2-small'`.
2. `analyse('depth')`: run it; **no heuristic fallback** — on `ModelNotAvailableError` show a clear message (draft copy).
3. `MasksPanel.tsx`: add `'depth'` to `CREATE_KINDS`; editor block for the depth kind = the **luminance range editor pattern** (two-handle range + feather — reuse that code, don't build a new control), labelled Near/Far (draft); creating a depth mask (also via `pickComponent`) calls `ensureAnalysis('depth', renderer)`.
   **Accept:** unit test with mocked session (normalisation, orientation 0 = near, size); manual: on a photo with a clear foreground/background, dragging the range moves the selection from near to far (screenshots at 3 ranges, desktop + 390px).

## Issue 10 — Cropped raster patches `M`

**Why:** each fill is currently a **full-frame** PNG; at 24 MP that is huge and bloats the saved edits. Remove would multiply this.
**Files:** `src/edits/patch.ts`, `src/app/patchCompositor.ts`, `src/edits/migrate.ts` (`validatePatches` at `:271`), `src/app/contentAwareFill.ts`, `src/app/AppShell.tsx` (`handleFillAt` at `:336`), tests: `src/edits/migrate.test.ts`, new `src/app/patchCompositor.browser.test.ts` (a `*.browser.test.ts` runs in Chromium).
**Do:**

1. `RasterPatch` gets `rect?: { x: number; y: number; width: number; height: number }` — source-pixel position of the blob inside the frame; **absent = legacy full-frame**. `makePatch(blob, rect?)`.
2. `composeSource`: with `rect` → `ctx.drawImage(bitmap, rect.x, rect.y)` (no scaling); without → today's code path unchanged.
3. `validatePatches`: accept optional integer `rect` fields ≥ 0; ignore anything malformed; legacy patches still load.
4. `fillRegion` returns `{ blob, rect } | null` and builds the PNG for the **window only** (`w×h`, alpha over the disc), not the full frame; `handleFillAt` → `makePatch(blob, rect)`.
   **Accept:** browser test: a patch with a rect draws at the offset; a legacy patch draws full-frame; old saved photos still open; a click-fill on a large image stores a small blob (assert size ≪ full frame).

## Issue 11 — Generative inpaint (MI-GAN) with PatchMatch fallback `L`

**Files:** new `src/ai/aiInpaint.ts` (+ `aiInpaint.test.ts`), `src/app/contentAwareFill.ts` (extract the shared window logic).
**API:** `removeObject(source: ImageData, mask: Uint8Array /* source w*h, 1 = remove */): Promise<{ blob: Blob; rect: Rect } | null>` (same shape as `fillRegion` after issue 10).
**Do:**

1. Mask bbox → expand for context (×2, at least 128 px, clamped to the image) → crop the window.
2. Model run per the **verified** MI-GAN contract (issue 7): if the model needs a fixed size (likely 512×512), resize the window with a canvas, run, resize the output back to window size.
3. **Blend only inside the mask:** `result = original·(1−m) + model·m` with `m` = the mask softened by ~2–3 px at window resolution. Return a window-sized RGBA PNG whose alpha = `m` (patch-overlay semantics, same as content-aware fill) + `rect`.
4. Fallback: on `ModelNotAvailableError` or any inference error → the existing PatchMatch (`inpaintInWorker`) on the same window and mask. Extract the shared "crop window / downscale / run / upscale / write patch" code out of `fillRegion` so both paths use it (don't copy-paste it).
5. Guard: if the mask bbox covers > ~60% of the image, return a typed error the UI can show ("area too large", draft) instead of running.
   **Tests (mocked `runInference`):** crop/rect math with the mask near an edge; output only differs from the original inside the mask; fallback runs when the model is missing; oversize mask is rejected.
   **Accept:** tests pass; manual check happens in issue 12.

## Issue 12 — Remove tool UI (paint, then remove) `L`

**Why:** the existing fill is click-a-disc; remove needs a painted area.
**Files:** `src/store/toolStore.ts` (+ test), `src/app/Viewport.tsx`, `src/app/AppShell.tsx`, `src/app/FillPanel.tsx` (or `RetouchPanel.tsx` — put it beside the existing fill controls), a small pure helper `src/app/removeMask.ts` (+ test) for rasterising strokes.
**Do:**

1. `toolStore`: `isRemoving`, `removeRadius` (reuse `DEFAULT_BRUSH_RADIUS`, clamp like `setFillRadius` at `toolStore.ts:171`), `removeDabs: BrushDab[]` (type from `mask.ts`: normalised `{x,y,radius,erase}`), actions `startRemove / stopRemove / addRemoveDab / undoRemoveDab / clearRemoveDabs`. Starting it must turn the other tools off, and every other `start*` must turn it off (see `toolStore.ts:81-184` — one `isRemoving: false` per existing action).
2. `Viewport.tsx`: when `isRemoving`, pointer-drag paints dabs (copy the painting handlers used for **brush masks** — search `isBrushingMask`) and draws the strokes as a translucent overlay (copy how `SpotOverlay` overlays). Pointer events so touch works.
3. `removeMask.ts`: `rasterizeDabs(dabs, w, h): Uint8Array` (circle fill, `erase` dabs clear) — pure, unit-tested.
4. `AppShell.tsx`: `handleRemove()`: read the untouched source (`renderer.readImage()` like `handleFillAt`), `rasterizeDabs` → `removeObject` (job `{kind:'fill', label:'Removing…'}` via `useJobStore`) → `addPatch(makePatch(blob, rect))` → `clearRemoveDabs()`. Errors → job error with the typed message. Confirm `addPatch` (`editStore.ts:391`) creates an undo step; if it doesn't, make it do what `addLocal` does.
5. Panel: a "Remove" group — toggle button, size slider, a "Remove" button (enabled when dabs exist), "Clear". **Keep the existing content-aware-fill controls working unchanged.** All strings are draft.
   **Accept (with the model present, screenshots desktop + 390px):** paint over an object → it disappears with plausible fill; undo/redo works; reload keeps it (patch with `rect`); export/print include it; with the model removed from `public/models` the PatchMatch fallback still works; leaving the tool (Escape/other tool) clears the overlay.

## Issue 13 — Docs, licences, handoff, final verification `S`

- `docs/adr/005-onnxruntime-web-ai-inference.md`: append what changed (models bundled, manager, analysis store, proxy worker).
- `public/models/MODELS.md` complete (from issue 7); mention models in `docs/DEVELOPER_GUIDE.md` (how to add/replace one).
- `HANDOFF.md`: correct the false "auto-mask wired" note, record the new architecture (analysis store, refine, patches with rect), and the decisions D1–D6.
- Final: all checks from §0, `npm run test:e2e`, `npm run build` then `npx vite preview` and exercise subject/depth/remove once under the **production CSP**; list every draft string for the owner.

---

## Appendix — things deliberately not done

- AI denoise (`src/ai/aiDenoise.ts`) stays unwired; no model chosen.
- Sky model: none (see D3).
- Bigger/better models (BiRefNet-lite fp16, LaMa int4) are possible later; they are >50 MB or licence-unverified, so they would be CDN-hosted, not committed.
- The new maps are local only; Supabase sync does not carry them (they re-compute).
