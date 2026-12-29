#version 300 es
// Lens corrections (#46): barrel/pincushion distortion, vignetting, chromatic aberration.
// Runs after geometry (crop/rotate) as a UV-remap pass in linear light.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
// Distortion: positive straightens barrel (bulging) lines, like Lightroom. -100..100.
uniform float u_distortion;
// Vignetting correction: positive brightens corners. -100..100.
uniform float u_lensVignette;
// Chromatic aberration: per-channel radial scale offset. -100..100.
uniform float u_caRed;
uniform float u_caBlue;

in vec2 v_uv;
out vec4 outColor;

const float DISTORT_SCALE = 0.005; // 100 → 0.5 k1
const float CA_SCALE      = 0.0002; // 100 → 0.02 fringe scale
const float VIG_SCALE     = 0.01;   // 100 → 1.0 gain

vec2 distort(vec2 uv, float k1) {
  float r2 = dot(uv, uv);
  return uv * (1.0 + k1 * r2);
}

void main() {
  float k1 = -u_distortion * DISTORT_SCALE;
  float caR = u_caRed * CA_SCALE;
  float caB = u_caBlue * CA_SCALE;

  vec2 c = v_uv - 0.5; // centred coords

  vec2 cd = distort(c, k1);

  vec2 uvG = clamp(cd + 0.5, vec2(0.0), vec2(1.0));
  vec2 uvR = clamp(cd * (1.0 + caR) + 0.5, vec2(0.0), vec2(1.0));
  vec2 uvB = clamp(cd * (1.0 + caB) + 0.5, vec2(0.0), vec2(1.0));

  float r = texture(u_input, uvR).r;
  float g = texture(u_input, uvG).g;
  float b = texture(u_input, uvB).b;
  float a = texture(u_input, uvG).a;

  // Lens vignetting: gain peaks at centre, falls off radially.
  float dist2 = dot(c, c);
  float vigGain = max(0.0, 1.0 + u_lensVignette * VIG_SCALE * dist2 * 4.0);

  outColor = vec4(vec3(r, g, b) * vigGain, a);
}
