#version 300 es
// Geometry (ARCHITECTURE §2, pass 0): crop, 90° rotation and flips applied as a
// UV remap while sampling the source. Runs at the OUTPUT (cropped/rotated)
// resolution; v_uv is 0..1 over the visible result. Must mirror sampleSourceUv()
// in edits/geometry.ts.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec4 u_crop;    // x, y, width, height in source UV
uniform int u_rotate90; // clockwise quarter turns, 0..3
uniform bool u_flipH;
uniform bool u_flipV;
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec2 o = v_uv;
  vec2 c;
  if (u_rotate90 == 1) c = vec2(o.y, 1.0 - o.x);
  else if (u_rotate90 == 2) c = vec2(1.0 - o.x, 1.0 - o.y);
  else if (u_rotate90 == 3) c = vec2(1.0 - o.y, o.x);
  else c = o;
  if (u_flipH) c.x = 1.0 - c.x;
  if (u_flipV) c.y = 1.0 - c.y;
  vec2 s = u_crop.xy + c * u_crop.zw;
  outColor = texture(u_input, s);
}
