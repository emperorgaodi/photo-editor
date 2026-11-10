# Bundled models

Small ONNX models run in the browser by onnxruntime-web (ADR-005). Each is verified
against the SHA-256 below before use (`src/ai/models.ts`). Total about 57 MB.

| Id                        | File                                | Used for          | Size         | SHA-256                                                            |
| ------------------------- | ----------------------------------- | ----------------- | ------------ | ------------------------------------------------------------------ |
| `u2netp`                  | `u2netp.onnx`                       | Subject mask      | 4,574,861 B  | `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` |
| `depth-anything-v2-small` | `depth-anything-v2-small-int8.onnx` | Depth mask        | 27,258,801 B | `01aa7a23de3f4a0ee1a2bb9997e6918104c85a9f95dea46d27b9b3fb0c6b9001` |
| `migan`                   | `migan_pipeline_v2.onnx`            | Generative remove | 28,079,181 B | `6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b` |

## Sources and licences

**u2netp** - U2-Net "p" (small) by Xuebin Qin et al., Apache-2.0
(<https://github.com/xuebinqin/U-2-Net>). ONNX file taken from
`BritishWerewolf/U-2-Netp` on Hugging Face at revision
`7112208dbac3a3642496c8d54e2f0f9bb3dc1dc8` (2025-03-07, Apache-2.0, security scan clean).
The identical file (same SHA-256) is hosted by 14 independent Hugging Face uploaders back to
February 2023, so the content is corroborated across sources and predates the July 2026
Hugging Face incident.

**depth-anything-v2-small** - Depth Anything V2 _Small_ by Lihe Yang et al., Apache-2.0
(<https://github.com/DepthAnything/Depth-Anything-V2>). Only the **Small** model is Apache-2.0;
the Base and Large models are CC-BY-NC and must not be used. int8 ONNX export from
`onnx-community/depth-anything-v2-small` on Hugging Face at revision
`4472b7362082ad9968fee890ca0f1e5aca36b93d` (the file itself unchanged since 2024-06-14; scans
clean; 130k+ downloads).

**migan** - MI-GAN by Picsart AI Research, MIT (<https://github.com/Picsart-AI-Research/MI-GAN>).
ONNX "pipeline v2" export from `andraniksargsyan/migan` on Hugging Face at revision
`1538c135034b8cfe7a8472f34d09c8a5a45b17a7` (committed 2023-11-25, MIT, security scan clean).
This is a community conversion, not an official Picsart file.

## How they were vetted (2026-11-10)

- SHA-256 of each download matches the checksum Hugging Face publishes for the file, and each
  is pinned to an exact revision above.
- Structural scan of the ONNX protobuf: parses cleanly to the last byte (no trailing data), only
  standard operators from the default ONNX domain (no custom operators), no external-data
  references, no sub-graphs or functions, weights account for essentially the whole file.
- ONNX is a data format, not code, and runs inside onnxruntime's WASM sandbox with no network
  access of its own. The remaining risk is a wrong or poor output, not code execution.
- Not used: `edgetools/u2netp` (repo created 2026-07-30, no downloads, security scan not run).

## Verified tensor contracts (read from the files)

- **u2netp** - input `input.1` float32 `[1,3,320,320]`; RGB scaled to 0..1 then normalised with
  mean `[0.485,0.456,0.406]`, std `[0.229,0.224,0.225]`; the reference preprocessor keeps the aspect
  ratio and pads to 320. Seven outputs; `1959` float32 `[1,1,320,320]` is the fused probability map
  (the others are side outputs).
- **depth-anything-v2-small** - input `pixel_values` float32 `[batch,3,H,W]` (dynamic; H and W
  multiples of 14, reference size 518); same ImageNet normalisation; output `predicted_depth`
  float32 `[batch,14*floor(H/14),14*floor(W/14)]`, relative inverse depth (larger = nearer).
- **migan** - inputs `image` uint8 `[batch,3,H,W]` (0..255) and `mask` uint8 `[batch,1,H,W]`;
  output `result` uint8 `[?,3,H,W]`. Which mask value means "fill this" is not documented; it is
  determined empirically when the remove tool is built.

## Adding or replacing a model

Put the file here, register it in `src/ai/models.ts` with its real size and SHA-256, add a row
above, and keep each model under 50 MB with a permissive licence. Never add a non-commercial
model. `src/ai/models.registry.test.ts` fails if a registered file is missing or does not match.
