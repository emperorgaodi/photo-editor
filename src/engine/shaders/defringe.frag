#version 300 es
// Defringe: removes the purple or green colour that lenses leave along high-contrast edges.
// A pixel loses its colour only when it is that hue AND sits next to a strong brightness
// change, so purple flowers and green leaves keep theirs.
// ponytail: fixed hues and a fixed 4px reach; add Lightroom's hue-range sliders if a
// lens's fringes fall outside them.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec2 u_texel;   // one photo pixel, whatever size is being rendered
uniform float u_purple; // 0..100
uniform float u_green;  // 0..100
in vec2 v_uv;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const vec2 DIRECTIONS[8] = vec2[8](
  vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
  vec2(0.7, 0.7), vec2(-0.7, 0.7), vec2(0.7, -0.7), vec2(-0.7, -0.7)
);

/** Roughly perceptual brightness, so edges in dark areas count too. */
float brightness(vec3 color) {
  return sqrt(max(dot(color, LUMA), 0.0));
}

void main() {
  vec4 color = texture(u_input, v_uv);
  float lo = brightness(color.rgb);
  float hi = lo;
  for (int i = 0; i < 8; i++) {
    for (float reach = 2.0; reach <= 4.0; reach += 2.0) {
      float near = brightness(texture(u_input, v_uv + DIRECTIONS[i] * reach * u_texel).rgb);
      lo = min(lo, near);
      hi = max(hi, near);
    }
  }
  float edge = smoothstep(0.25, 0.5, hi - lo);

  float peak = max(max(color.r, max(color.g, color.b)), 1e-4);
  float purple = smoothstep(0.05, 0.25, (min(color.r, color.b) - color.g) / peak);
  float green = smoothstep(0.05, 0.25, (color.g - max(color.r, color.b)) / peak);
  float amount = edge * max(purple * u_purple, green * u_green) / 100.0;

  outColor = vec4(mix(color.rgb, vec3(dot(color.rgb, LUMA)), amount), color.a);
}
