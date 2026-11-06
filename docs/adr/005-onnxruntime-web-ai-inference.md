# ADR-005: onnxruntime-web for client-side AI inference

**Status:** accepted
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

**Inference timings** (onnxruntime-web 1.18, Chrome 125, MacBook Air M2):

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
