# ADR-006: Natural-language edit assistant architecture

**Status:** accepted
**Date:** 2026-10-03
**Issue:** M8 "Spike — natural-language edit assistant architecture"

## Context

Issue #68 calls for "describe the look, AI moves the sliders". The user types
a phrase like "warm golden hour" or "lift the shadows a bit" and the app
translates it into `EditParams` deltas. The assistant must:
- Run without a mandatory server (the app is client-side first).
- Not require the user to supply an API key for casual use.
- Respond in under 2 s for short prompts on a modern laptop.
- Produce deterministic, bounded slider values (not prose).

## Decision

Use **Claude Haiku (via Anthropic Messages API)** with a structured output
prompt that maps a free-text description to a JSON `Partial<EditParams>` diff.

**Architecture:**
1. `src/ai/nlEditAssistant.ts` — the public entry point. Sends the user's
   prompt plus the current `EditParams` (for relative moves like "a bit more")
   to the Anthropic API via `fetch`.
2. The system prompt instructs Haiku to return only a JSON object with the
   slider keys it wants to change and their target values (not deltas), clamped
   to the ranges in `EDIT_RANGES`.
3. The response is parsed and validated against `EDIT_RANGES`; out-of-range
   values are clamped, unrecognised keys are dropped.
4. The diff is applied via `editStore.setParams(diff)` + `commit('AI edit:
   <prompt>')` so it is undoable.

**API key handling:**
- The user pastes their Anthropic API key once into Settings; it is stored in
  `localStorage` (not synced to any server).
- The key is never logged or included in error messages.
- If no key is set, the assistant shows an inline prompt to add one.

**Fallback (no key / offline):** the feature is hidden when no key is present;
there is no degraded-mode attempt with a local model (ONNX LLMs are too large
for this use case at present).

## Alternatives considered

- **Fully local small LLM (Phi-3-mini via transformers.js)** — Phi-3-mini
  is ~2 GB; impractical to serve or bundle. ONNX quantised versions still exceed
  400 MB. Revisit when 100 MB instruction-tuned models are reliable at this task.
- **Rule-based keyword parser** — covers common phrases cheaply but breaks on
  creative language. Rejected for the primary path; may be used as a fast
  pre-filter before the API call.
- **Gemini Nano (built-in API, Chrome 127+)** — behind a flag, not available
  on Safari/Firefox, no stable API surface. Revisit in 2025 H2.
- **OpenAI GPT-4o-mini** — comparable cost to Haiku; Anthropic API chosen for
  consistency with the project's existing AI dependency.

## Consequences

- Anthropic API key is user-supplied opt-in; the feature is a progressive
  enhancement, not a core requirement.
- `EDIT_RANGES` in `src/edits/ranges.ts` is the validation schema for AI
  outputs — no separate schema to maintain.
- The `commit('AI edit: …')` label makes AI-driven changes visible and
  reversible in the history panel.
- Network latency adds ~200–600 ms to response time on top of model inference;
  acceptable for a "describe the look" UX that is not real-time.
