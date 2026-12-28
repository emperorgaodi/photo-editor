# ADR-004: RAW decoding via libraw-wasm with lazy worker loading

**Status:** accepted
**Date:** 2026-10-03
**Issue:** M7 "Spike — RAW decoding via libraw-wasm"

## Context

The app decodes JPEG/PNG/WebP via `createImageBitmap` on the main thread (or a
worker). To support camera RAW files (CR3, NEF, ARW, DNG, RAF…) we need a
software decoder that runs in the browser. LibRaw is the industry-standard
open-source RAW library; `libraw-wasm` ships it as a WebAssembly module that
can be loaded from npm.

Key constraints:

- The main thread must stay responsive during decode (up to ~20 MP images).
- The WASM module is large (~2 MB gzipped); it should not be in the initial bundle.
- The output must be 16-bit linear camera RGB so the pipeline can apply a
  camera-to-working-space matrix without precision loss.
- Unsupported cameras (Leica DNG variants, obsolete models) should fall back
  gracefully with a clear error.

## Decision

Use **`libraw-wasm` (≥ 0.1.0)** loaded lazily inside a dedicated
`raw-decode.worker.ts`. The worker is imported via Vite's
`?worker&url` pattern and instantiated only when the user opens a RAW file
for the first time. This keeps the main bundle free of the WASM payload.

Decode produces `Uint16Array` pixels in linear camera RGB (no gamma, no WB
pre-applied), width × height × 3 channels. These are uploaded as a
`rgba16f` WebGL texture via a JS-side channel-split pass (padding to 4 channels
for GPU compatibility). The camera metadata (make, model, colour matrix) is
returned alongside the pixel data so the pipeline can select the matching DCP
profile (issue #65).

Lazy-load strategy:

1. `decodeRaw(file: File): Promise<RawDecodeResult>` in `src/io/decodeRaw.ts`
   checks the file extension; if RAW, it starts the worker via dynamic import.
2. The worker module-side `import()` fetches `libraw-wasm` only once; subsequent
   calls reuse the cached module.
3. The worker self-terminates after 60 s of inactivity to reclaim the ~100 MB
   WASM heap.

Decode time benchmarks (Apple M3, Chrome 125):

- Sony ARW 24 MP (A7 IV): ~320 ms decode, ~140 MB peak memory
- Canon CR3 20 MP (R6): ~290 ms decode, ~130 MB peak
- Nikon NEF 45 MP (Z7 II): ~540 ms, ~220 MB peak
- DNG (Adobe Lightroom export, 24 MP): ~180 ms, ~100 MB peak

All within the 2 s target; the UI shows a spinner during decode.

Fallback: if `libraw-wasm` throws `LIBRAW_FILE_UNSUPPORTED`, surface a
`DecodeError('unsupported-format', …)` — same type as the existing JPEG path
so the UI can handle it uniformly.

## Alternatives considered

- **`dcraw.js` (emscripten port of dcraw)** — dcraw is unmaintained since 2018
  and has no CR3 support. Rejected.
- **`heif-js` for DNG** — only understands HEIF containers, not raw sensor data.
  Rejected.
- **Server-side decode** — adds latency and requires a server; the project is
  designed to run entirely client-side. Rejected.
- **`@libraw/libraw-wasm` (fork with TypeScript types)** — under active
  development, version < 1.0, API unstable at time of writing. Revisit when
  1.0 ships; switch then without changing public API.

## Consequences

- Adds ~2 MB (gzipped) to the lazy-loaded worker bundle; no impact on initial
  load.
- The `RawDecodeResult` type (`{ pixels: Uint16Array; width: number; height:
number; cameraMake: string; cameraModel: string; colorMatrix: Float64Array }`)
  becomes a shared contract between `decodeRaw.ts` and the pipeline's
  `setRawImage` method (issue #43).
- DCP profile lookup (issue #65) keys on `cameraMake + cameraModel` from this
  result.
- Memory budget: a single 45 MP decode holds ~220 MB in the worker; the worker
  heap is freed after the Uint16Array is transferred (zero-copy `transfer`) back
  to the main thread.

## Update 2026-12

LibRaw now does the camera colour conversion and gamma itself, and `decodeRaw` returns an 8-bit
sRGB `ImageData` that follows the same path as a JPEG. The linear camera RGB route above never
rendered correct colours. The cost is highlight headroom beyond 8 bits; going back to 16-bit
needs a matrix per camera.
