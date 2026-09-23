#version 300 es
// Luminance-range mask: coverage 1 where the source luminance is in [lo, hi],
// feathering to 0 outside the band. Mirrors edits/mask.ts luminanceCoverage.
// Samples the (linear) source at v_uv; luminance is Rec.709 in linear light (a
// documented approximation — a perceptual scale is a refinement). Assumes identity
// geometry: under crop/rotate the sampled position drifts (v1 limitation).
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // source image
uniform vec2 u_range;      // (lo, hi), 0..1
uniform float u_feather;   // 0..1
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_input, v_uv).rgb;
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float f = max(1e-4, clamp(u_feather, 0.0, 1.0));
  float cov = smoothstep(u_range.x - f, u_range.x, lum) *
              (1.0 - smoothstep(u_range.y, u_range.y + f, lum));
  outColor = vec4(vec3(cov), 1.0);
}
