# Roadmap

Milestones are sequential. Finish M0–M3 before anything else: they are the foundation everything is layered on. Each milestone's issues are in `scripts/issues.json` and on GitHub.

Estimates assume one part-time developer with AI assistance.

| #   | Milestone              | Outcome                                                                        | Est.  |
| --- | ---------------------- | ------------------------------------------------------------------------------ | ----- |
| M0  | Foundation             | Repo, toolchain, CI, empty app shell with panels                               | 1 wk  |
| M1  | Rendering core         | Open a JPEG, see it on a WebGL2 canvas, pan/zoom, export it back               | 2 wk  |
| M2  | Basic adjustments      | Exposure, contrast, WB, saturation, whites/blacks, vignette, crop              | 2 wk  |
| M3  | Edit model             | Non-destructive edit stack, undo/redo, before/after, presets, persistence      | 2 wk  |
| M4  | Advanced tone & color  | Highlights/shadows, tone curve, HSL, color grading, clarity/dehaze, sharpen/NR | 4 wk  |
| M5  | Local adjustments      | Linear/radial/brush/luminance masks, per-mask params                           | 3 wk  |
| M6  | Library                | Multi-import, thumbnails, grid, EXIF, rating/flags, filters                    | 3 wk  |
| M7  | RAW & color management | libraw-wasm, camera profiles, ICC output, P3 display                           | 4 wk  |
| M8  | AI features            | Subject/sky masks, denoise, auto-tone                                          | 4 wk+ |
| M9  | Polish & ship          | Shortcuts, command palette, perf pass, a11y, PWA/offline, landing page         | 2 wk  |
| M10 | Desktop                | Tauri packaging for macOS/Windows/Linux, file associations, release CI         | 2 wk  |

Inspiration: [MeraRAW](https://www.meratech.co/) — a desktop RAW editor whose headline feature is natural-language editing that moves real sliders. Its feature set is folded into the list below and into the issues.

## Feature list (complete)

### Develop module

- Basic: exposure, contrast, highlights, shadows, whites, blacks
- White balance: temperature, tint, eyedropper, presets (as-shot/auto/daylight/…)
- Presence: texture, clarity, dehaze, vibrance, saturation
- Tone curve: parametric + point curve, RGB + per channel
- HSL / Color: hue, saturation, luminance per 8 bands
- Color grading: shadows/midtones/highlights wheels + blending/balance
- Detail: sharpen (amount/radius/detail/masking), luminance + color noise reduction
- Effects: vignette (amount/midpoint/feather), grain (amount/size/roughness)
- Geometry: crop with aspect presets, straighten, rotate 90°, flip
- Local: linear gradient, radial gradient, brush (size/feather/flow, erase), luminance range, color range, AI subject, AI sky; invert; per-mask any basic/color/detail param
- Histogram (live, RGB overlay), clipping indicators
- Before/after: toggle, split view
- Undo/redo with history panel
- Presets: built-in set, save user preset, apply to many
- Copy/paste settings between photos
- Versions: named snapshots per photo, preview, restore
- Looks: Original (no tone mapping), AgX filmic, user 3D LUTs (.cube) with strength
- Color grading models: Perceptual, Classic, Light-injection
- Retouch: spot heal and clone
- Camera panel: DCP camera profiles (auto-matched by EXIF), demosaic algorithm choice
- Lens: manual distortion/vignetting/CA
- Auto tone (M8)

### AI assistant (M8)

- Natural-language editing: "warm it up and lift the shadows" → real, editable slider moves; one undo step; auto-version before apply; revert whole batch
- AI auto-grade for flat RAW files
- AI subject/sky masks, AI denoise — all on-device
- Privacy: only a small preview + current params are sent to a hosted model (user's own API key); originals never leave the machine

### Library module

- Import from file picker / drag-drop / folder (File System Access API)
- Grid with virtualized thumbnails, loupe view
- EXIF panel (camera, lens, exposure, ISO, date, GPS)
- Rating (0–5), pick/reject flags, color labels
- Filter and sort by rating/flag/date/camera
- Formats: JPEG, PNG, WebP, TIFF (8/16-bit), HEIC/HEIF, JPEG XL, PSD (flattened), RAW (CR2/CR3/NEF/ARW/DNG…) with format + bit-depth badges
- Blur detection filter; near-duplicate stacks
- Background jobs queue with progress pill and cancel
- Batch export

### Export

- JPEG/PNG/WebP/16-bit TIFF, quality, resize (long edge / fit), sharpen for screen, metadata include/strip
- Colour spaces: sRGB, Display P3, Adobe RGB with embedded ICC
- Full-resolution tiled render for images larger than max GPU texture

### Platform

- Proxy rendering during slider drags; render graph re-runs only from the first dirty pass
- Command palette (Ctrl/Cmd+K)
- Modern (accordion rail) / Classic (panels) layout toggle — optional
- Desktop app via Tauri (M10)
- Keyboard shortcuts matching Lightroom where sensible
- PWA installable, works offline
- Dark theme only (v1)
- Accessible: all sliders keyboard-operable, ARIA on panels
