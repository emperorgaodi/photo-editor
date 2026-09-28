#version 300 es
// Rec.709 luminance of a linear-light colour, written to every channel. First
// step of the blurred-luminance guide used by halo-free highlights/shadows.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec3 c = texture(u_input, v_uv).rgb;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722));
  outColor = vec4(vec3(y), 1.0);
}
