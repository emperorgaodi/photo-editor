#version 300 es
// Depth-range mask: coverage 1 where the normalised depth is inside [near, far],
// feathering to 0 outside the band (0 = nearest, 1 = farthest). Uses the same
// feather convention as mask_luminance.frag so Depth and Luma feel alike.
// `u_depth` is the photo's depth map, already pushed through the crop/rotate/flip
// geometry by the renderer, so it lines up with the output pixel for pixel.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_depth; // depth in .r, 0 = nearest .. 1 = farthest
uniform vec2 u_range;      // (near, far), 0..1
uniform float u_feather;   // 0..1
in vec2 v_uv;
out vec4 outColor;

void main() {
  float d = texture(u_depth, v_uv).r;
  float f = max(1e-4, clamp(u_feather, 0.0, 1.0));
  float cov = smoothstep(u_range.x - f, u_range.x, d) *
              (1.0 - smoothstep(u_range.y, u_range.y + f, d));
  outColor = vec4(vec3(cov), 1.0);
}
