# Architecture

Expands §4–5 of [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) into enough detail that M1–M5 issues can be implemented without further design discussion. Where this document and an issue body disagree, **this document wins** — issues were written before the design was settled.

Contents: [1. Layers](#1-layers) · [2. Render pipeline](#2-render-pipeline) · [3. GPU memory](#3-gpu-memory-who-allocates-what) · [4. Recompute strategy](#4-recompute-strategy) · [5. Render resolution](#5-render-resolution) · [6. EditParams](#6-editparams-complete-reference) · [7. Serialization](#7-serialization-and-migration) · [8. Stores](#8-store-shape) · [9. Threading](#9-threading-model) · [10. Error handling](#10-error-handling-policy) · [11. Cross-platform](#11-cross-platform-support)

---

## 1. Layers

```
┌───────────────────────────────────────────────────────┐
│ app/     React shell, panels, tools, viewport          │  React
│ ui/      Reusable presentational components            │
├───────────────────────────────────────────────────────┤
│ store/   Zustand stores — the only mutable app state   │  React-aware
├───────────────────────────────────────────────────────┤
│ edits/   Edit model: types, ranges, history, presets   │  Pure TS
│ engine/  WebGL2 pipeline, passes, shaders              │  (no React)
│ io/      Decode, encode, export                        │
│ library/ Catalog, IndexedDB                            │
│ ai/      Models and the edit assistant                 │
└───────────────────────────────────────────────────────┘
```

Dependencies point downward only. `engine/` and `edits/` import nothing from `app/`, `ui/`, or `store/` — enforced by ESLint. The pipeline is driven by a store _subscription_ set up in `app/`, never by the engine reaching into the store.

---

## 2. Render pipeline

Two phases. **Source preparation** runs once per photo and is cached. **The render chain** re-runs whenever edit parameters change.

```mermaid
flowchart TD
    subgraph prep["Source preparation — cached per photo"]
        F[File bytes] --> D{RAW?}
        D -->|no| DJ[decode worker<br/>ImageBitmap]
        DJ --> UP[upload RGBA8] --> SL[pass: srgb_to_linear]
        D -->|yes| DR[libraw worker<br/>demosaic to Uint16]
        DR --> UR[upload RGBA16F] --> CM[pass: camera matrix + DCP]
        SL --> SRC[(sourceTex<br/>RGBA16F)]
        CM --> SRC
        SRC --> RT[pass: retouch<br/>heal / clone]
        RT --> WORK[(workingTex<br/>RGBA16F)]
    end

    subgraph chain["Render chain — re-runs on parameter change"]
        WORK --> GEO[geometry<br/>vertex transform + UV remap]
        GEO --> WB[white balance] --> EX[exposure] --> TONE[tone]
        GUIDE[(guideTex<br/>R16F at 1/4 res)] -.-> TONE
        TONE --> CURVE[tone curve LUT] --> COL[color: vibrance,<br/>saturation, HSL, grading]
        COL --> LOC[local adjustments<br/>loop over masks]
        MASKS[(maskTex per mask<br/>R8)] -.-> LOC
        LOC --> DET[detail: texture, clarity,<br/>dehaze, sharpen, NR]
        GUIDE -.-> DET
        DET --> FX[effects: vignette, grain]
        FX --> LOOK[look: AgX / LUT / none]
        LOOK --> OUT[output: display encode<br/>+ dither]
        OUT --> CANVAS[[canvas]]
        OUT --> HIST[histogram downsample<br/>+ readPixels]
    end
```

### Pass order and why

| #   | Pass                             | Reads                                                   | Notes                                                                                      |
| --- | -------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| —   | `srgb_to_linear` / camera matrix | —                                                       | Source prep. Exact piecewise sRGB curve, never `pow(2.2)`.                                 |
| —   | `retouch`                        | `retouch[]`                                             | Patches the source so every later pass sees healed pixels. Re-runs only when spots change. |
| 0   | geometry                         | `crop`, `angle`, `rotate90`, `flipH/V`, lens            | Vertex transform + UV remap, **not** a pixel pass. Free.                                   |
| 1   | `white_balance`                  | `temperature`, `tint`                                   | Per-channel multipliers. Must precede exposure so clipping behaves.                        |
| 2   | `exposure`                       | `exposure`                                              | `rgb *= exp2(exposure)`.                                                                   |
| 3   | `tone`                           | `highlights`, `shadows`, `whites`, `blacks`, `contrast` | Consumes `guideTex`; see [halo avoidance](#halo-avoidance).                                |
| 4   | `curve`                          | `toneCurve`                                             | Samples a 256×4 `R16F` LUT.                                                                |
| 5   | `color`                          | `vibrance`, `saturation`, `hsl`, `colorGrading`         | Works in the space chosen by ADR-002.                                                      |
| 6   | `local` ×N                       | `locals[]`                                              | Per mask: re-run passes 1–5 with merged params, `mix()` by mask.                           |
| 7   | `detail`                         | `texture`, `clarity`, `dehaze`, `sharpen*`, `noise*`    | Resolution-dependent — radii scale by `previewScale`.                                      |
| 8   | `effects`                        | `vignette*`, `grain*`                                   | Post-crop, so the vignette follows the crop.                                               |
| 9   | `look`                           | `look`                                                  | AgX / 3D LUT / none.                                                                       |
| 10  | `output`                         | display profile                                         | Linear → sRGB/P3/Adobe RGB, ordered dither when the target is 8-bit.                       |

Exposure and white balance were planned as separate passes, but white balance, exposure and contrast were later fused into one GPU pass (commit 3e5f406, #52); the table above shows the logical order, not the pass count.

### Halo avoidance

`highlights`, `shadows`, `clarity` and `dehaze` all weight their effect by local brightness. Weighting by the _pixel's own_ luminance produces halos at high-contrast edges. All four instead read `guideTex`, a blurred luminance image:

1. Downsample the working texture to ¼ render resolution.
2. Compute luminance (Rec.709 weights, linear light).
3. Separable Gaussian, radius ≈ 2% of the long edge, horizontal then vertical.

`guideTex` is computed once per frame and shared. If halos persist on test images, upgrade the blur to a guided filter — same texture, same consumers, a contained change.

---

## 3. GPU memory: who allocates what

A 24 MP `RGBA16F` texture is ~192 MB. Memory is the binding constraint, so ownership is explicit.

| Resource               | Owner           | Format     | Size                                   | Lifetime                                                                    |
| ---------------------- | --------------- | ---------- | -------------------------------------- | --------------------------------------------------------------------------- |
| `sourceTex`            | `PhotoRenderer` | RGBA16F    | source res, capped at `maxTextureSize` | Photo open → close                                                          |
| `workingTex`           | `PhotoRenderer` | RGBA16F    | same as source                         | Allocated only when `retouch[]` is non-empty; otherwise aliases `sourceTex` |
| `pingA`, `pingB`       | `Pipeline`      | RGBA16F    | render res                             | Reallocated when render res changes                                         |
| `guideTex`, `guideTmp` | `Pipeline`      | R16F       | ¼ render res                           | Same                                                                        |
| `maskTex[]`            | `MaskPool`      | R8         | render res                             | Pooled, max 8 live, LRU-evicted                                             |
| `lutTex`               | `Pipeline`      | R16F 256×4 | 2 KB                                   | Rebuilt when `toneCurve` changes                                            |
| `cubeLutTex`           | `LookCache`     | RGB16F 3D  | ≤ 64³                                  | While a `.cube` look is selected                                            |
| `histogramTex`         | `Histogram`     | RGBA8      | ≤ 256×256                              | Permanent                                                                   |

Rules:

- **Never** hold more than `source + working + 2 ping-pong + guides` at full size at once.
- Ping-pong buffers are reallocated only when render resolution actually changes — never per frame.
- `EXT_color_buffer_float` is required for `RGBA16F` render targets. When absent, fall back to `RGBA8` throughout and show a one-time warning: banding becomes visible but the editor still works.
- Export allocates its own full-resolution target and frees it immediately. It never reuses preview buffers.

---

## 4. Recompute strategy

> **This supersedes the M1 issue "Proxy rendering during slider drag + dirty-stage render graph"**, which proposed caching the output framebuffer of _every_ pass. At full resolution that is 10+ textures × 192 MB — not viable.

What is actually expensive:

1. **Decode / demosaic** — hundreds of ms. Cached in `sourceTex`.
2. **Retouch** — proportional to spot count. Cached in `workingTex`.
3. **Blur for `guideTex`** — several passes at ¼ res.
4. **Mask rasterization** — brush strokes especially.
5. Everything else — a handful of full-screen draws, roughly 1 ms total.

So we cache the four expensive artefacts by key, and re-run the cheap chain in full every frame:

```ts
// engine/pipeline.ts
interface CacheKeys {
  source: string; // photoId + demosaic + cameraProfileId
  working: string; // source key + hash(retouch)
  guide: string; // working key + hash(crop, angle) + renderRes
  mask: string; // per mask: hash(mask definition) + renderRes
}
```

Each frame compares new keys with cached ones and rebuilds only what changed. This is simpler than a general dirty-stage graph, uses a fraction of the memory, and captures nearly all of the benefit.

**Proxy rendering** is separate and still required. On drag start the render resolution drops to 50% (25% if the previous frame exceeded 16 ms); on drag end it returns to full preview resolution. Guide and mask caches are keyed by resolution, so they rebuild once per transition rather than every frame.

---

## 5. Render resolution

| Mode               | Resolution                                                                                          |
| ------------------ | --------------------------------------------------------------------------------------------------- |
| Preview (idle)     | `min(viewportCSS × devicePixelRatio, sourceSize, maxTextureSize)`                                   |
| Preview (dragging) | Preview × 0.5, or × 0.25 when the last frame took more than 16 ms                                   |
| Thumbnail          | 256 px or 1024 px long edge, rendered by a second offscreen `Pipeline`                              |
| Export             | Full source resolution; tiled at 2048² with 64 px overlap when a dimension exceeds `maxTextureSize` |

`previewScale = renderWidth / sourceWidth` is a uniform available to every pass. Any pass with a pixel-space radius (sharpen, noise reduction, grain, blur) **must** multiply by it, or previews will not match exports. This is the most likely source of "the export looks different" bugs.

---

## 6. `EditParams` complete reference

All ranges are inclusive. `Default` is the value in `DEFAULT_EDITS` and the value a double-click on the slider restores. Transcribe these tables into `src/edits/ranges.ts`; panels are generated from that file, so the documentation and the UI cannot drift apart.

### Basic

| Field        | Range      | Step | Default | Unit / meaning                          |
| ------------ | ---------- | ---- | ------- | --------------------------------------- |
| `exposure`   | −5 … 5     | 0.05 | 0       | EV (stops)                              |
| `contrast`   | −100 … 100 | 1    | 0       | Sigmoid strength about 0.18 linear grey |
| `highlights` | −100 … 100 | 1    | 0       | Guide-weighted, upper tones             |
| `shadows`    | −100 … 100 | 1    | 0       | Guide-weighted, lower tones             |
| `whites`     | −100 … 100 | 1    | 0       | Soft-knee remap of the top of the range |
| `blacks`     | −100 … 100 | 1    | 0       | Soft-knee remap of the bottom           |

### White balance

| Field         | Range      | Step | Default | Unit / meaning                                                                                                                                                                                                     |
| ------------- | ---------- | ---- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `temperature` | −100 … 100 | 1    | 0       | Normalised blue↔yellow. **0 always means as-shot.** For RAW the UI displays Kelvin by mapping this offset onto the as-shot Kelvin from EXIF; the stored value stays normalised so RAW and non-RAW share one model. |
| `tint`        | −100 … 100 | 1    | 0       | Green↔magenta                                                                                                                                                                                                      |

### Presence

| Field        | Range      | Step | Default | Unit / meaning                                                                            |
| ------------ | ---------- | ---- | ------- | ----------------------------------------------------------------------------------------- |
| `texture`    | −100 … 100 | 1    | 0       | Unsharp mask, radius 2–3 px                                                               |
| `clarity`    | −100 … 100 | 1    | 0       | Unsharp mask, large radius, midtone-weighted                                              |
| `dehaze`     | −100 … 100 | 1    | 0       | Dark-channel-prior approximation                                                          |
| `vibrance`   | −100 … 100 | 1    | 0       | Saturation weighted by `(1 − current saturation)`, reduced on hues 20–50° to protect skin |
| `saturation` | −100 … 100 | 1    | 0       | Lerp toward Rec.709 luminance                                                             |

### Detail

| Field              | Range   | Step | Default (RAW) | Default (JPEG etc.) |
| ------------------ | ------- | ---- | ------------- | ------------------- |
| `sharpenAmount`    | 0 … 150 | 1    | 40            | 0                   |
| `sharpenRadius`    | 0.5 … 3 | 0.1  | 1             | 1                   |
| `sharpenDetail`    | 0 … 100 | 1    | 25            | 25                  |
| `sharpenMasking`   | 0 … 100 | 1    | 0             | 0                   |
| `noiseLuma`        | 0 … 100 | 1    | 0             | 0                   |
| `noiseLumaDetail`  | 0 … 100 | 1    | 50            | 50                  |
| `noiseColor`       | 0 … 100 | 1    | 25            | 0                   |
| `noiseColorDetail` | 0 … 100 | 1    | 50            | 50                  |

RAW files arrive unsharpened with raw colour noise, so they get a non-zero baseline. A JPEG was already sharpened in-camera and must not be sharpened again by default. `createDefaultEdits(isRaw: boolean)` therefore replaces a single `DEFAULT_EDITS` constant.

### Effects

| Field               | Range      | Step | Default |
| ------------------- | ---------- | ---- | ------- |
| `vignetteAmount`    | −100 … 100 | 1    | 0       |
| `vignetteMidpoint`  | 0 … 100    | 1    | 50      |
| `vignetteFeather`   | 0 … 100    | 1    | 50      |
| `vignetteRoundness` | −100 … 100 | 1    | 0       |
| `grainAmount`       | 0 … 100    | 1    | 0       |
| `grainSize`         | 0 … 100    | 1    | 25      |
| `grainRoughness`    | 0 … 100    | 1    | 50      |

Grain uses a seed derived from `photoId`, so preview and export are identical.

### Tone curve

```ts
interface CurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

interface ToneCurve {
  rgb: CurvePoint[]; // default [{ x: 0, y: 0 }, { x: 1, y: 1 }]
  red: CurvePoint[]; // default identity
  green: CurvePoint[];
  blue: CurvePoint[];
  parametric: {
    highlights: number; // -100..100, default 0
    lights: number;
    darks: number;
    shadows: number;
  };
}
```

Points are sorted by `x`; the first is pinned to `x = 0` and the last to `x = 1`; 2–16 points per channel. Interpolation is **monotone cubic** (Fritsch–Carlson), which cannot overshoot — an ordinary cubic spline produces values outside 0..1 and visible artefacts. `parametric` generates an adjustment that is composed with the point curve before the LUT is built.

### HSL

```ts
type HueBand = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta';

interface HslAdjustment {
  hue: number; // -100..100, default 0
  saturation: number; // -100..100, default 0
  luminance: number; // -100..100, default 0
}

type Hsl = Record<HueBand, HslAdjustment>;
```

Band centres: red 0°, orange 30°, yellow 60°, green 120°, aqua 180°, blue 240°, purple 280°, magenta 320°. Weights are smooth overlapping windows such that every hue is covered by exactly two bands whose weights sum to 1 — so an identical adjustment on all eight bands equals a global adjustment. Unit-test that property.

### Colour grading

```ts
interface GradeWheel {
  hue: number; // 0..360, default 0
  saturation: number; // 0..100, default 0
  luminance: number; // -100..100, default 0
}

interface ColorGrading {
  shadows: GradeWheel;
  midtones: GradeWheel;
  highlights: GradeWheel;
  global: GradeWheel;
  blending: number; // 0..100, default 50 — overlap of the luminance windows
  balance: number; // -100..100, default 0 — shifts the shadow/highlight midpoint
  model: 'perceptual' | 'classic' | 'light'; // default 'perceptual'
}
```

`perceptual` shifts hue and chroma at constant luminance. `classic` applies lift/gamma/gain RGB offsets. `light` adds tinted light in linear space, so it brightens as it tints.

### Geometry and lens

| Field            | Range                    | Default | Meaning                                                                   |
| ---------------- | ------------------------ | ------- | ------------------------------------------------------------------------- |
| `crop`           | `{x, y, w, h}` each 0..1 | `null`  | Normalised to the **unrotated** source, so it survives resolution changes |
| `angle`          | −45 … 45                 | 0       | Degrees, step 0.1; the crop auto-shrinks to stay inside the frame         |
| `rotate90`       | 0 \| 1 \| 2 \| 3         | 0       | Clockwise quarter turns, applied before `angle`                           |
| `flipH`, `flipV` | boolean                  | false   |                                                                           |
| `aspectLock`     | string \| null           | `null`  | e.g. `'1:1'`, `'3:2'`; a UI constraint only                               |
| `distortion`     | −100 … 100               | 0       | Barrel/pincushion, k1 model                                               |
| `lensVignetting` | 0 … 100                  | 0       | Corner brightness correction                                              |
| `caRedCyan`      | −100 … 100               | 0       | Lateral chromatic aberration                                              |
| `caBlueYellow`   | −100 … 100               | 0       |                                                                           |

### Look and camera

| Field             | Values                                                            | Default                                          |
| ----------------- | ----------------------------------------------------------------- | ------------------------------------------------ |
| `look.kind`       | `'original'` \| `'agx'` \| `'lut'`                                | `'agx'` for RAW, `'original'` for rendered files |
| `look.lutId`      | string \| undefined                                               | `undefined`                                      |
| `look.strength`   | 0 … 100                                                           | 100                                              |
| `cameraProfileId` | string \| null                                                    | `null` = auto-match from EXIF                    |
| `demosaic`        | `'ahd'` \| `'dht'` \| `'vng'` \| `'ppg'` \| `'dcb'` \| `'linear'` | `'ahd'`                                          |

A JPEG already carries a display tone curve, so applying AgX on top would tone-map it twice — hence the split default.

---

## 7. Serialization and migration

```ts
interface EditState {
  version: number; // schema version, currently 1
  global: EditParams;
  locals: LocalAdjustment[];
  retouch: RetouchSpot[];
}
```

Stored in IndexedDB as a plain JSON-compatible object: no class instances, no `Map`, no `Date`. Timestamps elsewhere (`createdAt`, `updatedAt`) are epoch-millisecond integers, so structured clone and `JSON.stringify` behave identically.

```ts
// edits/migrate.ts
type Migration = (state: Record<string, unknown>) => Record<string, unknown>;

/** Keyed by the version being upgraded FROM. */
const MIGRATIONS: Record<number, Migration> = {};

export const CURRENT_VERSION = 1;

/**
 * Upgrades a stored state to CURRENT_VERSION.
 * @throws EditMigrationError if the state is from a newer build or malformed.
 */
export function migrate(stored: unknown): EditState;
```

Rules:

- **Adding a field with a default needs no migration.** On load, `{ ...createDefaultEdits(isRaw), ...stored.global }` fills gaps. Only renames, removals and changes of meaning need an entry.
- Migrations run in ascending order, are pure functions, and are unit-tested against a stored fixture for every past version. Fixtures are never deleted.
- A state from a **newer** version cannot be safely downgraded. Refuse to open that photo, leave the stored JSON untouched, and tell the user to update. Never silently discard settings.
- Every loaded value is validated against §6: out-of-range numbers are clamped, unknown keys dropped. Stored data is a trust boundary — it may have been written by a buggy older build.

---

## 8. Store shape

Five stores were planned, split by what invalidates them. The table below is that original core; the code now has about 25 stores in `src/store/` (library, collections, masks, tools, analysis, presets and so on), still split on the same rule.

| Store        | Holds                                                             | Persisted                     |
| ------------ | ----------------------------------------------------------------- | ----------------------------- |
| `uiStore`    | Active module, panel visibility, right panel width, layout mode   | localStorage — **built (M0)** |
| `photoStore` | Catalog, `currentPhotoId`, selection, ratings/flags, filters      | IndexedDB                     |
| `editStore`  | Current `EditState`, undo history, `historyIndex`                 | IndexedDB, debounced 500 ms   |
| `viewStore`  | `zoom`, `panX`, `panY`, `fitMode`, active tool, before/after mode | No — resets per session       |
| `jobStore`   | Background jobs: id, kind, label, progress, cancel                | No                            |

Why the split matters: a slider drag writes `editStore` at 60 Hz. If catalog or zoom state lived in the same store, every grid thumbnail would re-render on every frame.

### Connecting the store to the engine

The render loop must **not** run inside React rendering. `app/Viewport.tsx` sets up one subscription on mount:

```ts
useEffect(() => {
  const canvas = canvasRef.current;
  if (!canvas) return;
  const renderer = createRenderer(canvas);
  // subscribe() fires outside React; the renderer coalesces to one draw per frame.
  const unsubscribe = useEditStore.subscribe((state) => renderer.requestRender(state.edits));
  return () => {
    unsubscribe();
    renderer.dispose();
  };
}, []);
```

`requestRender` stores the latest state and schedules a single `requestAnimationFrame`, so a burst of store writes produces one draw.

### Undo coalescing

History pushes on the `onCommit` boundary the Slider already emits (drag end, key press, typed value) — never on `onChange`. Commits to the **same parameter** within 300 ms additionally merge into one entry, so holding an arrow key produces one undo step rather than thirty. History is capped at 100 entries; versions (M3) provide long-term restore points.

---

## 9. Threading model

| Thread                                              | Work                                                                        |
| --------------------------------------------------- | --------------------------------------------------------------------------- |
| Main                                                | React, all WebGL calls, pointer input                                       |
| `decode.worker` (pool of `hardwareConcurrency − 1`) | `createImageBitmap`, EXIF, TIFF/HEIC/JXL/PSD decoding                       |
| `raw.worker`                                        | libraw-wasm demosaic to 16-bit linear; lazy-loaded (~5 MB) on the first RAW |
| `thumbnail.worker`                                  | Thumbnail encode, blur score, dHash                                         |
| `ai.worker`                                         | onnxruntime-web inference                                                   |

The GL context stays on the main thread. `OffscreenCanvas` in a worker would free the main thread during export, but it complicates pointer interaction and context sharing; revisit only if M9 profiling shows a need.

Workers exchange structured-clone messages and **transfer** `ImageBitmap` and `ArrayBuffer` objects rather than copying them. Every long-running worker task reports progress through `jobStore` and honours a cancel signal.

---

## 10. Error handling policy

Errors surface where the user can act on them. Nothing is swallowed.

| Failure                           | Handling                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unsupported or corrupt file       | Typed `DecodeError` naming the file; skip it, continue the import, list failures at the end                                                              |
| WebGL2 unavailable                | Blocking screen naming the requirement — the editor cannot function without it                                                                           |
| `EXT_color_buffer_float` missing  | Fall back to `RGBA8`, warn once, keep working                                                                                                            |
| GL context lost                   | Handle `webglcontextlost`; on `webglcontextrestored` recreate resources and re-upload from the cached decode. Edits live in the store and are unaffected |
| IndexedDB quota                   | Warn at 80%; block new imports at 100% with a clear message                                                                                              |
| Stored state from a newer version | Refuse to open, keep the stored JSON intact, ask the user to update                                                                                      |
| AI provider error                 | Show the provider's message, keep the prompt, leave the edit unchanged                                                                                   |

Custom errors live beside the module that throws them and extend `Error` with a machine-readable `code`. Validation happens at trust boundaries — file input, stored JSON, AI responses — using the ranges in §6.

---

## 11. Cross-platform support

**Target:** current stable Chrome, Edge, Firefox and Safari on Windows, macOS and Linux. It is a browser application, so there is no per-OS build — but browsers differ, and Safari is where most of the risk sits.

### Capability matrix

| Capability                                 | Chromium (all OSes) | Firefox | Safari (macOS)                  | Fallback                                                       |
| ------------------------------------------ | ------------------- | ------- | ------------------------------- | -------------------------------------------------------------- |
| WebGL2                                     | Yes                 | Yes     | Yes                             | Blocking screen                                                |
| `RGBA16F` render targets                   | Yes                 | Yes     | Yes, historically less reliable | `RGBA8` + warning. **Test every M1 pass in Safari.**           |
| Folder / save pickers (File System Access) | Yes                 | No      | No                              | `<input type="file" multiple webkitdirectory>` + download link |
| HEIC decode                                | No                  | No      | Native                          | libheif wasm, lazy-loaded                                      |
| Display-P3 canvas                          | Yes                 | Limited | Yes                             | sRGB output — verify in M7                                     |
| WebGPU (AI inference)                      | Yes                 | Partial | Yes on recent versions          | onnxruntime WASM backend                                       |

Feature-detect every row at runtime. **Never branch on user-agent strings** for capabilities.

### Keyboard shortcuts

Every shortcut written as `Ctrl+X` in an issue means **`Mod+X`**: ⌘ on macOS, Ctrl elsewhere. Never hardcode `ctrlKey`.

```ts
// app/platform.ts
export const IS_MAC = /mac/i.test(navigator.userAgentData?.platform ?? navigator.platform);

/** True when the platform's primary shortcut modifier is held. */
export function isModKey(event: KeyboardEvent): boolean {
  return IS_MAC ? event.metaKey : event.ctrlKey;
}
```

Platform detection is acceptable _here_ because the modifier is a convention, not a capability. Shortcut labels render `⌘K` on macOS and `Ctrl+K` elsewhere.

### Desktop app (M10)

Tauri uses **WebView2 (Chromium) on Windows** and **WKWebView (Safari's engine) on macOS**. The Mac desktop build therefore inherits Safari's WebGL behaviour, which makes Safari compatibility mandatory rather than optional.

### Testing

CI runs on Ubuntu. From M1 onward, Playwright runs both the **Chromium** and **WebKit** projects, so Safari's engine is exercised on every PR without needing a Mac runner. WebKit on Linux is close to but not identical to Safari on macOS; before each release, do a manual smoke test on a real Mac.
