#version 300 es
// Local-contrast (unsharp on a blurred-luminance guide), in linear light. Drives
// both Clarity (coarse guide, large radius) and Texture (fine guide, small
// radius): the same maths, a different guide. Positive amounts add local
// contrast, negative soften. Midtone-weighted so blacks and whites are spared.
// A documented approximation, not a Lightroom-exact model.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform sampler2D u_guide; // blurred Rec.709 luminance in .r
uniform float u_amount;    // -100..100
in vec2 v_uv;
out vec4 outColor;

const float GAIN = 0.9;

void main() {
  vec4 color = texture(u_input, v_uv);
  float blurred = texture(u_guide, v_uv).r;
  float luma = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  float detail = luma - blurred; // local contrast (high-pass)

  // Strongest at mid-grey, tapering to 0 at black/white to avoid crushing them.
  float mid = 1.0 - abs(2.0 * clamp(blurred, 0.0, 1.0) - 1.0);
  float amt = (u_amount / 100.0) * GAIN * mid;

  outColor = vec4(max(color.rgb + detail * amt, vec3(0.0)), color.a);
}
