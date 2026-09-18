#version 300 es
// Film grain in the effects slot (after the vignette, before the display encode),
// in linear light. The noise is sampled in UV space, not pixel space, so the
// grain pattern is identical at preview and export resolution — a fixed seed
// keeps it deterministic ("export matches preview"). This is a plausible
// approximation, not a film-stock-accurate model.
//
//   amount    — strength of the grain (0 = none)
//   size      — particle size (larger = coarser cells)
//   roughness — contrast of the grain (higher = harsher)
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_amount;    // 0..100
uniform float u_size;      // 0..100
uniform float u_roughness; // 0..100
in vec2 v_uv;
out vec4 outColor;

const vec2 SEED = vec2(12.9898, 78.233);

float hash(vec2 p) {
  return fract(sin(dot(p, SEED)) * 43758.5453);
}

// Interpolated value noise on a lattice of `cells` cells across the frame.
float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec4 color = texture(u_input, v_uv);
  if (u_amount == 0.0) {
    outColor = color;
    return;
  }
  // Larger size → fewer cells → coarser grain.
  float cells = mix(700.0, 90.0, u_size / 100.0);
  float n = valueNoise(v_uv * cells) - 0.5;
  // Roughness sharpens the distribution toward its extremes.
  float rough = mix(1.0, 2.5, u_roughness / 100.0);
  n = sign(n) * pow(abs(n) * 2.0, 1.0 / rough) * 0.5;

  float strength = (u_amount / 100.0) * 0.25; // up to ±0.125 in linear light
  outColor = vec4(max(color.rgb + n * strength, 0.0), color.a);
}
