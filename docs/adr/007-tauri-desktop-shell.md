# ADR-007: Tauri 2 as the desktop shell

**Status:** accepted
**Date:** 2026-10-03
**Issue:** M10 "Spike — Tauri desktop shell feasibility"

## Context

The app is currently a web app (PWA). To ship as a native desktop application
with file-system access, native file associations (.CR3, .NEF, .ARW, .DNG),
and optional native RAW decoding without a WASM size penalty, we need a
desktop shell. The two mainstream options are Tauri 2 and Electron.

## Decision

Use **Tauri 2** (Rust back-end, system webview front-end).

**WebGL2 availability:**

- macOS (WebKit/WKWebView 616+): WebGL2 available; Display-P3 canvas works.
- Windows (WebView2/Edge 106+): WebGL2 available; P3 canvas available on
  Win 11 22H2+ with colour-managed displays.
- Linux (WebKitGTK 2.42+): WebGL2 supported; P3 canvas unavailable (GTK
  compositor does not forward colour spaces). The app falls back to sRGB
  silently via `createGlContext`'s existing try/catch.

**RAW decoding on desktop:** Use the existing `libraw-wasm` worker (ADR-004)
unchanged on all platforms. The native alternative (`rawler`/`libraw-rs` as a
Tauri sidecar) would halve decode time but doubles the Rust build complexity
and platform CI surface. Defer until perf profiling shows WASM is a bottleneck.

**File system access:**

- Tauri's `fs` plugin replaces the `<input type="file">` flow for drag-and-drop
  and file associations; the web-side `File` API still works for manual picks.
- The app registers `.cr3`, `.nef`, `.arw`, `.dng`, `.raf`, `.rw2` file
  associations in `tauri.conf.json`.

**Signing and notarisation:**

- macOS: Apple Developer ID certificate; notarised via `xcrun notarytool`.
- Windows: EV code-signing certificate; submitted to Microsoft SmartScreen
  portal after first release.
- Linux: `.AppImage` (universal) + `.deb` + `.rpm` via Tauri's bundler.

## Alternatives considered

- **Electron** — ships its own Chromium (~150 MB overhead). Chromium's WebGL2
  and P3 canvas support is complete, which is a point in its favour. However,
  the binary size and memory overhead make Tauri the better trade-off for this
  mostly-GPU app. Revisit if WebKitGTK WebGL2 support becomes a blocking issue.
- **Native Rust/Slint UI** — complete rewrite; no web assets reuse. Rejected.
- **PWA only** — file associations and native GPU memory limits make a pure PWA
  insufficient for a professional RAW editor. Deferred for the lite/web version.

## Consequences

- Adds a `src-tauri/` directory with `Cargo.toml`, `tauri.conf.json`, and Tauri
  plugin registrations.
- CI adds macOS (x86_64 + aarch64), Windows (x86_64), and Ubuntu (x86_64)
  build jobs; each produces a signed installer artifact.
- The Vite config gains a `tauri` mode that skips the service worker and sets
  `base: './'` for local file loading.
- WebGL2 on Windows requires WebView2 runtime (pre-installed on Win 11,
  auto-installed by the Tauri installer on Win 10).
