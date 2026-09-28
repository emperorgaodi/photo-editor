#version 300 es
// The dark channel: min(r,g,b) of a linear colour, written to every channel.
// Blurred, it estimates the atmospheric haze veil (dark-channel prior) that the
// dehaze pass removes.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_input, v_uv).rgb;
  float m = min(c.r, min(c.g, c.b));
  outColor = vec4(vec3(m), 1.0);
}
