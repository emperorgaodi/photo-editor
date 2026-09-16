# ADR-001: Raw WebGL2 instead of three.js / WebGPU

**Status:** accepted
**Date:** 2026-09-16
**Issue:** M1 "WebGL2 pipeline skeleton"

## Context

The editor needs per-pixel image math at interactive rates on 24 MP images. Options: CPU (Canvas2D/ImageData), three.js, raw WebGL2, WebGPU.

## Decision

Raw WebGL2 with a full-screen quad and one fragment shader per pass, float (`RGBA16F`) ping-pong framebuffers.

## Alternatives considered

- CPU ImageData — 100+ ms per slider move on large images; unusable.
- three.js — brings scene graph, cameras, materials we never use; hides framebuffer control we need.
- WebGPU — better long-term, but Safari support and tooling are still uneven; revisit at M9. Keep shaders simple so a port is mechanical.

## Consequences

We write ~15 small GLSL files and a thin TS pipeline. Must handle `EXT_color_buffer_float` absence with an 8-bit fallback.
