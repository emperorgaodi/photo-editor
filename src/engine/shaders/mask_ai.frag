#version 300 es
// Subject/sky mask coverage pass (#76): samples the photo's analysis map and
// outputs it as the mask value. The map is an RGBA8 texture (coverage in .r) that
// the renderer has already pushed through the crop/rotate/flip geometry, so it
// lines up with the output. It is at analysis resolution; bilinear filtering
// handles the upscale to the output resolution.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_coverage; // coverage in .r, 0..1
in vec2 v_uv;
out vec4 outColor;

void main() {
  float cov = texture(u_coverage, v_uv).r;
  outColor = vec4(cov, cov, cov, cov);
}
