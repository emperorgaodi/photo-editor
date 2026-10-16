#version 300 es
// Combines a mask component into a running composite coverage (.r).
// add: max(a, b); subtract: a * (1 - b). u_input is the composite so far,
// u_mask the component's coverage.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // composite so far
uniform sampler2D u_mask;  // component coverage in .r
uniform bool u_subtract;
in vec2 v_uv;
out vec4 outColor;

void main() {
  float a = texture(u_input, v_uv).r;
  float b = texture(u_mask, v_uv).r;
  float c = u_subtract ? a * (1.0 - b) : max(a, b);
  outColor = vec4(c, c, c, 1.0);
}
