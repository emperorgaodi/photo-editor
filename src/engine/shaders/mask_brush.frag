#version 300 es
// Brush mask coverage: rasterises a list of soft round dabs into all channels.
// Each dab is one texel of u_dabs (xy = normalised centre, z = radius, w = ±1 for
// paint/erase). Paint dabs take the max coverage, erase dabs subtract. Mirrors
// edits/mask.ts `brushCoverage`. Position-driven, so — like the other masks — it is
// only accurate under identity geometry (v1 caveat; see mask_luminance.frag).
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // unused; kept for the pass contract
uniform sampler2D u_dabs; // MAX_BRUSH_DABS x 1 data texture
uniform int u_dabCount;
uniform float u_feather;
in vec2 v_uv;
out vec4 outColor;

// Must match MAX_BRUSH_DABS in edits/mask.ts.
const int MAX_DABS = 1024;

void main() {
  float f = max(1e-4, u_feather);
  float paint = 0.0;
  float erase = 0.0;
  for (int i = 0; i < MAX_DABS; i++) {
    if (i >= u_dabCount) break;
    vec4 dab = texelFetch(u_dabs, ivec2(i, 0), 0);
    float d = distance(v_uv, dab.xy) / max(dab.z, 1e-6);
    float c = 1.0 - smoothstep(1.0 - f, 1.0, d);
    if (dab.w < 0.0) erase = max(erase, c);
    else paint = max(paint, c);
  }
  float cov = clamp(paint - erase, 0.0, 1.0);
  outColor = vec4(cov, cov, cov, 1.0);
}
