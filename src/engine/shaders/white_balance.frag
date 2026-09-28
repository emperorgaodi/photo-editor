#version 300 es
// White balance in linear light (ARCHITECTURE §2, pass 1 — before exposure so
// clipping behaves). Per-channel multipliers, green anchored at 1. Must match
// whiteBalanceMultipliers() in edits/whiteBalance.ts.
//
//   t = temperature / 100, m = tint / 100        (both normalised, 0 = as-shot)
//   tintGain = 1 + 0.4 * m
//   mulR = (1 + 0.4 * t) * tintGain
//   mulG = 1
//   mulB = (1 - 0.4 * t) * tintGain
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_temperature; // -100..100
uniform float u_tint;        // -100..100
in vec2 v_uv;
out vec4 outColor;

const float TEMP_STRENGTH = 0.4;
const float TINT_STRENGTH = 0.4;

void main() {
  vec4 color = texture(u_input, v_uv);
  float t = u_temperature / 100.0;
  float m = u_tint / 100.0;
  float tintGain = 1.0 + TINT_STRENGTH * m;
  vec3 mul = vec3((1.0 + TEMP_STRENGTH * t) * tintGain, 1.0, (1.0 - TEMP_STRENGTH * t) * tintGain);
  outColor = vec4(color.rgb * mul, color.a);
}
