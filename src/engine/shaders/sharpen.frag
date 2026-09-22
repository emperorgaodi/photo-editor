#version 300 es
// Sharpening: a luminance unsharp mask at pixel scale, in linear light. A 3x3
// Gaussian blur of the luminance is subtracted from the centre luminance and the
// resulting high-pass detail is added back to every channel (hue preserved).
// Radius is one texel, so sharpening is strongest at 100% zoom / full-res export;
// like every editor, the preview is an approximation best judged at 1:1.
// A documented approximation, not a Lightroom-exact model.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec2 u_texel;  // 1/width, 1/height of this pass's target
uniform float u_amount; // 0..100
in vec2 v_uv;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float MAX_GAIN = 2.0; // amount 100 => 2x the high-pass detail

float lumaAt(vec2 uv) {
  return dot(texture(u_input, uv).rgb, LUMA);
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec2 t = u_texel;

  // 3x3 Gaussian (corners 1, edges 2, centre 4) / 16.
  float blurred =
      (lumaAt(v_uv + vec2(-t.x, -t.y)) + lumaAt(v_uv + vec2(t.x, -t.y)) +
       lumaAt(v_uv + vec2(-t.x, t.y)) + lumaAt(v_uv + vec2(t.x, t.y))) *
          (1.0 / 16.0) +
      (lumaAt(v_uv + vec2(0.0, -t.y)) + lumaAt(v_uv + vec2(-t.x, 0.0)) +
       lumaAt(v_uv + vec2(t.x, 0.0)) + lumaAt(v_uv + vec2(0.0, t.y))) *
          (2.0 / 16.0) +
      lumaAt(v_uv) * (4.0 / 16.0);

  float detail = dot(color.rgb, LUMA) - blurred;
  float amt = (u_amount / 100.0) * MAX_GAIN;
  outColor = vec4(max(color.rgb + detail * amt, vec3(0.0)), color.a);
}
