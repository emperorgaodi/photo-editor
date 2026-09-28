#version 300 es
// Radial (elliptical) mask: coverage 1 inside, feathering to 0 at the ellipse
// edge, written to every channel. Mirrors edits/mask.ts radialCoverage. v_uv is
// normalised over the displayed image so the mask follows the crop.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input; // unused; bound by the pass runner
uniform vec2 u_center;
uniform vec2 u_radius;   // (radiusX, radiusY)
uniform float u_rotation;
uniform float u_feather; // 0..1
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec2 c = v_uv - u_center;
  float cs = cos(-u_rotation);
  float sn = sin(-u_rotation);
  vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) / max(u_radius, vec2(1e-6));
  float d = length(r); // 1 at the ellipse edge
  float inner = 1.0 - clamp(u_feather, 0.0, 1.0);
  float cov = d <= inner ? 1.0 : (d >= 1.0 ? 0.0 : 1.0 - smoothstep(inner, 1.0, d));
  outColor = vec4(vec3(cov), 1.0);
}
