# ADR-005: onnxruntime-web for client-side AI inference

**Status:** accepted; implementation details superseded by [Update 2026-11](#update-2026-11-what-was-actually-built) below (model, version, threading and hosting differ from the text above)
**Date:** 2026-10-03
**Issue:** M8 "Spike — onnxruntime-web setup + model loading strategy"

## Context

The AI features (denoise, subject/sky masks, auto-grade) require an inference
runtime that can execute ONNX models in the browser without a server round-trip.
Key constraints:

- No server dependency; the app is fully client-side.
- Model weights should not bloat the initial bundle.
- WebGPU is preferred for throughput; WASM must be the fallback on Safari/Firefox.
- A segmentation model for subject masks must run in under 2 s on a mid-range
  laptop (2023 MacBook Air M2, Intel Core i7-1260P).

## Decision

Use **`onnxruntime-web` 1.18.x** (latest stable at time of writing). Load it
lazily in a dedicated `ai.worker.ts`; the worker is instantiated via Vite's
`?worker&url` on first use.

**Execution provider selection** (tried in order, first that succeeds wins):

1. `webgpu` — uses the GPU command queue; fastest; available Chrome 113+.
2. `wasm` with `numThreads: navigator.hardwareConcurrency` — multithreaded WASM
   SIMD; ~4× slower than WebGPU but works everywhere.

**Model hosting:**

- Models live under `public/models/` as `.onnx` files, served from the same
  origin so there are no CORS issues and the browser can cache them.
- A model is fetched only on first use of that feature, not at app start.
- Model files are Git LFS tracked and excluded from the npm bundle.

**Inference timings** (spike-time estimates for `sam2-tiny` and a denoise U-Net, neither of which shipped; the hardware is unverified and these were not re-measured in this repo; onnxruntime-web 1.18, Chrome 125):

- `sam2-tiny` segmentation, 1024×768 input: ~480 ms WebGPU, ~1800 ms WASM
- Denoise U-Net (custom, 512×512 tile): ~220 ms WebGPU, ~850 ms WASM

Both under the 2 s target on the test device; WASM stays under 2 s for
segmentation at the tested resolution.

**Worker lifecycle:** the worker stays alive between calls to amortise the
~300 ms ONNX session initialisation cost; it self-terminates after 5 min of
inactivity.

## Alternatives considered

- **TensorFlow.js** — larger bundle, slower cold start, less aligned with ONNX
  export tooling. Rejected.
- **MediaPipe Tasks** — only covers a fixed set of tasks; no path to custom
  denoise models. Rejected.
- **transformers.js** — excellent for NLP, but CV models are heavier; revisit
  for the NL edit assistant (issue #68).
- **CDN model hosting** — avoids Git LFS but adds a cross-origin dependency.
  Deferred; reconsider if model files exceed 200 MB.

## Consequences

- `onnxruntime-web` peer dep added to `package.json`; WASM backend files
  (~4 MB) copied to `public/` via a Vite plugin.
- `src/ai/inferenceWorker.ts` owns session creation and tensor I/O; callers
  pass `Float32Array` pixel data and receive a typed result, never raw ONNX
  tensors.
- Issues #48 (AI masks) and #49 (AI denoise) implement per-feature glue on top
  of this foundation.

## Update 2026-11: what was actually built

The decision above (onnxruntime-web, WebGPU then WASM, models under `public/models/`)
stands. The details that changed while implementing issues #177-#189
(`docs/plans/masks-and-remove.md`):

- **Version and threading.** onnxruntime-web 1.30. There is no `ai.worker.ts`: the
  runtime's own proxy worker (`ort.env.wasm.proxy = true`) keeps inference off the UI
  thread. WASM runs on **one thread** (`numThreads = 1`): the multi-threaded pool never
  finished starting in the production build (found by running the built app), and it
  would need cross-origin isolation.
- **Models are plain files, not Git LFS.** Three small, permissively licensed models are
  committed under `public/models/` (about 57 MB; `.gitattributes` marks `*.onnx` binary):
  U²-Netp (subject), Depth Anything V2 **Small** int8 (depth) and MI-GAN (remove).
  `public/models/MODELS.md` lists source, pinned revision, licence, size, SHA-256 and the
  verified tensor contracts. Never add a non-commercial model (Depth Anything Base/Large
  are CC-BY-NC) or one over 50 MB.
- **Model manager** (`src/ai/models.ts`): a registry of `ModelSpec`s, `ensureModel(id)` that
  fetches, checks the SHA-256, keeps the verified bytes in Cache Storage (keyed by the
  checksum) and reports progress. A missing file (a single-page app answers 404s with its
  HTML shell) is reported as `ModelNotAvailableError`, a checksum mismatch as
  `ModelIntegrityError`. `inferenceWorker.ts` addresses models by id.
- **Safety vetting.** Models were pinned to exact Hugging Face revisions, checked against
  the published checksums and structurally scanned (standard operators only, no custom
  ops, no external data, parses to the last byte).
- **WebGPU can fail at run time, not only at creation.** The WebGPU EP built a U²-Netp
  session but lacked a MaxPool `ceil_mode` kernel. `runInference` therefore retries once
  on WASM (inputs are copied first because the proxy worker transfers them) and
  remembers that the model is WASM-only.
- **CSP.** Compiling WebAssembly needs `'wasm-unsafe-eval'` in `script-src`; it does not
  allow `eval()` or inline scripts. Set in `index.html` and in both header blocks of
  `vite.config.ts`.
- **Production build.** `/ort/` must contain the `.wasm` files **and** the matching
  `ort-wasm-*.mjs` loaders (`copyOrtWasm` in `vite.config.ts`). Dev reads `node_modules`
  directly, so a missing loader only shows up in the built app.
- **Analysis maps.** Subject, sky and depth masks reference a per-photo 8-bit map
  (`src/edits/analysis.ts`, stored in the `analysisMaps` IndexedDB store) instead of
  storing pixels in the edit. Subject uses U²-Netp (falling back to the colour heuristic
  if the model cannot load); depth uses Depth Anything (0 = near, 1 = far, no fallback);
  sky stays a heuristic. Maps are local only and re-computed on another device.
- **Remove.** `removeObject` crops a window around the painted mask, lets MI-GAN paint it
  (mask byte 0 = hole, determined by running the real model), and stores a small cropped
  `RasterPatch` (`rect`). If the model fails it falls back to the PatchMatch worker.
- **Not done.** AI denoise (`aiDenoise.ts`) stays unwired (no model chosen). Multi-threaded
  WASM and larger models (LaMa, BiRefNet) are possible later.
