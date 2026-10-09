#version 300 es
// Whites and blacks: soft-knee remap of the top and bottom of the tone range,
// in linear light (ARCHITECTURE §2, tone pass — highlights/shadows are M4).
//
//   whites > 0 lifts the brightest tones (toward clipping), < 0 pulls them in.
//   blacks > 0 lifts the darkest tones,                      < 0 deepens them.
// Each is weighted by a smooth window so midtones stay put; identity at 0. This
// is a plausible approximation, not a Lightroom-exact curve.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_whites; // -100..100
uniform float u_blacks; // -100..100
in vec2 v_uv;
out vec4 outColor;

// ponytail: 0.12 matches LR's perceived magnitude; was 0.5 (additive linear shifts are ~4x too strong vs LR's log-space curve)
const float STRENGTH = 0.12;

vec3 remap(vec3 rgb) {
  vec3 highWeight = smoothstep(vec3(0.25), vec3(1.0), rgb);
  vec3 lowWeight = 1.0 - smoothstep(vec3(0.0), vec3(0.75), rgb);
  vec3 shifted = rgb
    + (u_whites / 100.0) * STRENGTH * highWeight
    + (u_blacks / 100.0) * STRENGTH * lowWeight;
  return max(shifted, vec3(0.0));
}

void main() {
  vec4 color = texture(u_input, v_uv);
  outColor = vec4(remap(color.rgb), color.a);
}
