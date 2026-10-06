#version 300 es
// Vibrance and saturation, in linear light (ARCHITECTURE §2, colour pass).
//
//   saturation: global lerp toward Rec.709 luminance. -100 = greyscale.
//   vibrance:   same lerp, but weighted by (1 - current saturation) so muted
//               colours move more than already-vivid ones, and softened on skin
//               hues (~20–50°) to protect faces.
// Identity at 0 for both.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_vibrance;   // -100..100
uniform float u_saturation; // -100..100
uniform float u_bw;         // 0=colour, 1=full B&W
in vec2 v_uv;
out vec4 outColor;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float hue360(vec3 c) {
  float mx = max(max(c.r, c.g), c.b);
  float mn = min(min(c.r, c.g), c.b);
  float d = mx - mn;
  if (d < 1e-6) return 0.0;
  float h;
  if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return h * 60.0;
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 rgb = color.rgb;
  float lum = dot(rgb, LUMA);

  if (u_vibrance != 0.0) {
    float mx = max(max(rgb.r, rgb.g), rgb.b);
    float mn = min(min(rgb.r, rgb.g), rgb.b);
    float sat = mx > 1e-5 ? (mx - mn) / mx : 0.0;
    float h = hue360(rgb);
    // 0.5× effect across roughly 20–50°, full effect elsewhere.
    float skin = 1.0 - 0.5 * smoothstep(15.0, 20.0, h) * (1.0 - smoothstep(50.0, 55.0, h));
    float amount = (u_vibrance / 100.0) * (1.0 - sat) * skin;
    rgb = mix(vec3(lum), rgb, 1.0 + amount);
  }

  if (u_saturation != 0.0) {
    rgb = mix(vec3(lum), rgb, 1.0 + u_saturation / 100.0);
  }

  if (u_bw > 0.5) {
    rgb = vec3(dot(rgb, LUMA));
  }

  outColor = vec4(max(rgb, vec3(0.0)), color.a);
}
