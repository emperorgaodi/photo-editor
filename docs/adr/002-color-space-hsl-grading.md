# ADR-002: OKLCH for HSL and colour grading

**Status:** accepted
**Date:** 2026-09-22
**Issue:** M4 "Spike — color space for HSL and grading (HSL vs OKLCH)"

## Context

The HSL panel (hue/sat/lum per colour band) and the colour-grading wheels both need
a colour space to express "shift this hue", "make this band more saturated" and
"tint the shadows warm" in. The rest of the pipeline works in **linear-light**
sRGB. Classic HSL/HSV is cheap and matches older Lightroom, but it is not
perceptually uniform: a hue rotation there also changes perceived lightness, and
equal saturation steps look uneven across hues, which shows up as muddy or
posterised skies and skin when the sliders are pushed.

## Decision

Do HSL and grading maths in **OKLCH** (the cylindrical form of Björn Ottosson's
OKLab). Convert linear sRGB → OKLab → OKLCH, adjust `L`/`C`/`h`, convert back.
Hue bands are wedges in OKLCH hue; band membership is a smooth weight so a pixel
near a band edge is shared between neighbours (no banding).

## Alternatives considered

- **Classic HSL/HSV** — cheapest, literal match to old Lightroom. Rejected: hue
  shifts change perceived brightness and saturation steps are uneven; the whole
  reason to pick a space here is to avoid those artefacts.
- **HSLuv / CIELAB** — perceptual too, but OKLab is cheaper, better-behaved for
  blues, and already the modern default for this kind of work.

## Consequences

- New shared maths: `engine/oklab.ts` (CPU reference) + the same conversions inline
  in the HSL/grading shaders, kept in sync like `colorMath.ts` mirrors the sRGB
  passes. Conversions run in linear light (no sRGB gamma round-trip).
- OKLab→linear-sRGB can produce out-of-gamut (negative) channels for extreme
  chroma; clamp to ≥0 at the end of each pass (a documented approximation; proper
  gamut mapping is a later refinement).
- Slightly more shader ALU per HSL/grading pass than classic HSL — acceptable at
  our pass count.
