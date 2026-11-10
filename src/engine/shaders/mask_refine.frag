#version 300 es
// Edge refinement of a mask (the "Edge" slider). `u_input` is the already-feathered
// (blurred) coverage in .r. Moving the 0.5 contour of that blur grows or shrinks the
// selection while keeping a soft ramp: positive `u_edge` selects more, negative less.
// The ramp is clamped inside (0, 1) so empty areas stay empty and full areas stay full.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // blurred coverage in .r
uniform float u_edge;      // -1 (shrink) .. 1 (grow)
in vec2 v_uv;
out vec4 outColor;

void main() {
  float t  = 0.5 - 0.4 * u_edge;
  float h  = 0.25 * (1.0 - 0.5 * abs(u_edge));
  float lo = clamp(t - h, 0.001, 0.97);
  float hi = clamp(t + h, lo + 0.02, 0.999);
  float c  = smoothstep(lo, hi, texture(u_input, v_uv).r);
  outColor = vec4(c, c, c, c);
}
