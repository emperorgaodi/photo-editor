#version 300 es
// White balance + exposure + contrast merged into one pass (#52 performance).
// Saves one full-resolution texture read/write vs running them separately.
// Math is identical to white_balance.frag + exposure_contrast.frag in sequence.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_temperature; // -100..100
uniform float u_tint;        // -100..100
uniform float u_exposure;    // stops
uniform float u_contrast;    // -100..100
in vec2 v_uv;
out vec4 outColor;

const float TEMP_STRENGTH   = 0.4;
const float TINT_STRENGTH   = 0.4;
const float CONTRAST_PIVOT  = 0.18;

void main() {
  vec4 color = texture(u_input, v_uv);

  // White balance: per-channel multipliers, green anchored at 1.
  float t = u_temperature / 100.0;
  float m = u_tint / 100.0;
  float tintGain = 1.0 + TINT_STRENGTH * m;
  vec3 mul = vec3((1.0 + TEMP_STRENGTH * t) * tintGain, 1.0, (1.0 - TEMP_STRENGTH * t) * tintGain);
  vec3 rgb = color.rgb * mul;

  // Exposure: linear scale in stops.
  rgb *= exp2(u_exposure);

  // Contrast: gamma about 0.18 linear grey.
  if (u_contrast != 0.0) {
    float slope = exp2(u_contrast / 100.0);
    rgb = CONTRAST_PIVOT * pow(max(rgb / CONTRAST_PIVOT, vec3(0.0)), vec3(slope));
  }

  outColor = vec4(rgb, color.a);
}
