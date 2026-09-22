#version 300 es
// Composites a locally-adjusted image over the running result by a mask:
// out = mix(base, adjusted, coverage). u_input is the adjusted image, u_base the
// previous result, u_mask the coverage (in .r). u_invert flips the coverage so a
// local can apply outside its mask. In linear light.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // adjusted
uniform sampler2D u_base;  // previous result
uniform sampler2D u_mask;  // coverage in .r
uniform bool u_invert;
in vec2 v_uv;
out vec4 outColor;

void main() {
  float c = texture(u_mask, v_uv).r;
  if (u_invert) c = 1.0 - c;
  vec4 adjusted = texture(u_input, v_uv);
  vec4 base = texture(u_base, v_uv);
  outColor = vec4(mix(base.rgb, adjusted.rgb, c), adjusted.a);
}
