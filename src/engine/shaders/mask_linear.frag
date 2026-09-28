#version 300 es
// Linear (graduated) mask: writes coverage 1 on the u_p0 side, ramping to 0 at
// u_p1, into every channel. Mirrors edits/mask.ts linearCoverage. Coordinates are
// normalised over the displayed image (v_uv), so the mask follows the crop.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // unused; bound by the pass runner
uniform vec2 u_p0;
uniform vec2 u_p1;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec2 d = u_p1 - u_p0;
  float len2 = dot(d, d);
  float cov = 1.0;
  if (len2 > 0.0) {
    float t = clamp(dot(v_uv - u_p0, d) / len2, 0.0, 1.0);
    cov = 1.0 - smoothstep(0.0, 1.0, t);
  }
  outColor = vec4(vec3(cov), 1.0);
}
