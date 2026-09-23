#version 300 es
// Colour-range mask: coverage 1 where the source colour is within u_tolerance of
// u_color, feathering to 0 beyond it. Mirrors edits/mask.ts colorRangeCoverage.
// Distance is Euclidean in linear RGB (a documented approximation). Samples the
// source at v_uv → accurate under identity geometry (v1 limitation).
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // source image
uniform vec3 u_color;      // target colour, linear RGB
uniform float u_tolerance;
uniform float u_feather;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_input, v_uv).rgb;
  float d = distance(c, u_color);
  float f = max(1e-4, clamp(u_feather, 0.0, 1.0));
  float cov = 1.0 - smoothstep(u_tolerance, u_tolerance + f, d);
  outColor = vec4(vec3(cov), 1.0);
}
