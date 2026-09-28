#version 300 es
// One direction of a separable Gaussian blur, on the `.r` channel. Run twice
// (horizontal then vertical) to build the blurred-luminance guide. `u_dir` is the
// per-tap offset in UV space (direction × spacing), so the blur radius is defined
// in image fractions and is independent of the guide's pixel resolution.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec2 u_dir;
in vec2 v_uv;
out vec4 outColor;

// Normalised 9-tap Gaussian (sigma ≈ 2 taps).
const float W0 = 0.1633;
const float W1 = 0.1531;
const float W2 = 0.1183;
const float W3 = 0.0754;
const float W4 = 0.0396;

void main() {
  float sum = texture(u_input, v_uv).r * W0;
  sum += texture(u_input, v_uv + u_dir * 1.0).r * W1;
  sum += texture(u_input, v_uv - u_dir * 1.0).r * W1;
  sum += texture(u_input, v_uv + u_dir * 2.0).r * W2;
  sum += texture(u_input, v_uv - u_dir * 2.0).r * W2;
  sum += texture(u_input, v_uv + u_dir * 3.0).r * W3;
  sum += texture(u_input, v_uv - u_dir * 3.0).r * W3;
  sum += texture(u_input, v_uv + u_dir * 4.0).r * W4;
  sum += texture(u_input, v_uv - u_dir * 4.0).r * W4;
  outColor = vec4(vec3(sum), 1.0);
}
