# Roadmap

Milestones are sequential. Finish M0–M3 before anything else: they are the foundation everything is layered on. Each milestone's issues are in `scripts/issues.json` and on GitHub.

Estimates assume one part-time developer with AI assistance.

| # | Milestone | Outcome | Est. |
|---|---|---|---|
| M0 | Foundation | Repo, toolchain, CI, empty app shell with panels | 1 wk |
| M1 | Rendering core | Open a JPEG, see it on a WebGL2 canvas, pan/zoom, export it back | 2 wk |
| M2 | Basic adjustments | Exposure, contrast, WB, saturation, whites/blacks, vignette, crop | 2 wk |
| M3 | Edit model | Non-destructive edit stack, undo/redo, before/after, presets, persistence | 2 wk |
| M4 | Advanced tone & color | Highlights/shadows, tone curve, HSL, color grading, clarity/dehaze, sharpen/NR | 4 wk |
| M5 | Local adjustments | Linear/radial/brush/luminance masks, per-mask params | 3 wk |
| M6 | Library | Multi-import, thumbnails, grid, EXIF, rating/flags, filters | 3 wk |
| M7 | RAW & color management | libraw-wasm, camera profiles, ICC output, P3 display | 4 wk |
| M8 | AI features | Subject/sky masks, denoise, auto-tone | 4 wk+ |
| M9 | Polish & ship | Shortcuts, perf pass, a11y, PWA/offline, landing page | 2 wk |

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
- Auto tone (M8)

### Library module
- Import from file picker / drag-drop / folder (File System Access API)
- Grid with virtualized thumbnails, loupe view
- EXIF panel (camera, lens, exposure, ISO, date, GPS)
- Rating (0–5), pick/reject flags, color labels
- Filter and sort by rating/flag/date/camera
- Batch export

### Export
- JPEG/PNG/WebP, quality, resize (long edge / fit), sharpen for screen, metadata include/strip
- Full-resolution tiled render for images larger than max GPU texture

### Platform
- Keyboard shortcuts matching Lightroom where sensible
- PWA installable, works offline
- Dark theme only (v1)
- Accessible: all sliders keyboard-operable, ARIA on panels
