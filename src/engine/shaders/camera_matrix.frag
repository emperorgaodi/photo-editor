#version 300 es
// Apply a 3×3 camera-to-working-space color matrix to linear camera RGB.
// u_matrix is column-major (GLSL mat3 convention): pass Float32Array(9) in column order.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform mat3 u_matrix;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 color = texture(u_input, v_uv);
  outColor = vec4(u_matrix * color.rgb, color.a);
}
