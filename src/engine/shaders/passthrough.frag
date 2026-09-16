#version 300 es
// Copies the input unchanged. Used as the final blit and as the engine's golden test.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;

void main() {
  outColor = texture(u_input, v_uv);
}
