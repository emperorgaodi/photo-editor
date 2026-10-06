#version 300 es
// Linear light → sRGB encoding (IEC 61966-2-1), then ordered dithering.
// Must match linearToSrgb() in engine/colorMath.ts.
//
// Dithering: a smooth gradient in float has more levels than an 8-bit output can
// hold, and quantising it produces visible bands. Adding a fixed ±½-step pattern
// before quantisation turns bands into fine noise the eye averages away.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
// One 8-bit step (1/255) when the output is 8-bit; 0 for float outputs.
uniform float u_ditherAmount;
// Shown where the view extends past the image. Already sRGB-encoded.
uniform vec3 u_background;
// When true, paint blown highlights red and crushed shadows blue (clipping preview).
uniform bool u_showClipping;
// When true, paint out-of-sRGB-gamut pixels with a warning overlay (soft proofing).
uniform bool u_gamutWarn;
in vec2 v_uv;
out vec4 outColor;

// Solid markers for clipped channels; a deliberate override, never dithered.
const vec3 CLIP_HIGHLIGHT = vec3(1.0, 0.0, 0.0);
const vec3 CLIP_SHADOW = vec3(0.0, 0.0, 1.0);
// Gamut warning: out-of-gamut pixels shown in vivid yellow-green.
const vec3 GAMUT_WARN = vec3(0.0, 1.0, 0.5);

vec3 encodeSrgb(vec3 linear) {
  vec3 c = max(linear, 0.0);
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  // The two segments meet at the threshold, so which side it falls on is immaterial.
  return mix(low, high, step(0.0031308, c));
}

// Standard 4×4 Bayer matrix (column-major), as an offset in [-0.47, 0.47].
float bayer4(vec2 fragCoord) {
  const mat4 BAYER = mat4(
    0.0, 12.0, 3.0, 15.0,
    8.0, 4.0, 11.0, 7.0,
    2.0, 14.0, 1.0, 13.0,
    10.0, 6.0, 9.0, 5.0
  );
  ivec2 cell = ivec2(mod(fragCoord, 4.0));
  return (BAYER[cell.x][cell.y] + 0.5) / 16.0 - 0.5;
}

void main() {
  bool isInsideImage = all(greaterThanEqual(v_uv, vec2(0.0))) && all(lessThanEqual(v_uv, vec2(1.0)));
  if (!isInsideImage) {
    outColor = vec4(u_background, 1.0);
    return;
  }
  vec4 color = texture(u_input, v_uv);
  vec3 encoded = encodeSrgb(color.rgb) + bayer4(gl_FragCoord.xy) * u_ditherAmount;
  // Clipping reads the linear value: >= 1 is blown, <= 0 is crushed, per channel.
  if (u_showClipping) {
    if (any(greaterThanEqual(color.rgb, vec3(1.0)))) encoded = CLIP_HIGHLIGHT;
    else if (any(lessThanEqual(color.rgb, vec3(0.0)))) encoded = CLIP_SHADOW;
  }
  // Soft proofing gamut warning: flag any pixel outside the sRGB [0,1] range.
  if (u_gamutWarn && !u_showClipping) {
    if (any(greaterThan(color.rgb, vec3(1.0))) || any(lessThan(color.rgb, vec3(0.0)))) {
      encoded = GAMUT_WARN;
    }
  }
  outColor = vec4(encoded, color.a);
}
