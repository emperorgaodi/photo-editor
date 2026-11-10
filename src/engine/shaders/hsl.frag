#version 300 es
// Per-band HSL in OKLCH (ADR-002), in linear light. Eight colour bands, each with
// a hue / saturation / luminance strength (-100..100). A pixel's OKLCH hue picks
// smooth weights across the bands (so band edges don't posterise); the weighted
// strengths shift its hue, scale its chroma and nudge its lightness. Out-of-gamut
// results are clamped to >= 0. A documented approximation, not Lightroom-exact.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_hue[8]; // per-band hue shift   -100..100
uniform float u_sat[8]; // per-band saturation  -100..100
uniform float u_lum[8]; // per-band luminance   -100..100
in vec2 v_uv;
out vec4 outColor;

// OKLCH hue centres (degrees) of the eight named bands:
// red, orange, yellow, green, aqua, blue, purple, magenta.
const float CENTER[8] = float[8](29.0, 60.0, 110.0, 142.0, 195.0, 264.0, 302.0, 328.0);
const float BAND_WIDTH = 55.0; // degrees of influence either side of a centre
const float HUE_MAX_DEG = 30.0; // strength 100 => 30 degree hue rotation

float cube(float x) { return x * x * x; }

vec3 linearToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  float l_ = pow(max(l, 0.0), 1.0 / 3.0);
  float m_ = pow(max(m, 0.0), 1.0 / 3.0);
  float s_ = pow(max(s, 0.0), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_);
}

vec3 oklabToLinear(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  float l = cube(l_);
  float m = cube(m_);
  float s = cube(s_);
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}

// Smallest absolute angular distance (degrees) between two hues.
float hueDistance(float a, float b) {
  float d = abs(a - b);
  return min(d, 360.0 - d);
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 lab = linearToOklab(color.rgb);
  float chroma = length(lab.yz);
  float hueDeg = degrees(atan(lab.z, lab.y));
  if (hueDeg < 0.0) hueDeg += 360.0;

  // Smooth band weights from the pixel hue, normalised so they sum to 1.
  float weights[8];
  float total = 0.0;
  for (int i = 0; i < 8; i++) {
    float w = max(0.0, 1.0 - hueDistance(hueDeg, CENTER[i]) / BAND_WIDTH);
    w = w * w; // soften the falloff
    weights[i] = w;
    total += w;
  }
  if (total <= 0.0) {
    outColor = color; // achromatic pixels have no band; leave them alone
    return;
  }

  float hue = 0.0;
  float sat = 0.0;
  float lum = 0.0;
  for (int i = 0; i < 8; i++) {
    float wn = weights[i] / total;
    hue += wn * u_hue[i];
    sat += wn * u_sat[i];
    lum += wn * u_lum[i];
  }

  // Chroma scales how strongly hue/sat act, so near-grey pixels barely move.
  float chromaGate = clamp(chroma / 0.05, 0.0, 1.0);
  float hueRad = radians((hue / 100.0) * HUE_MAX_DEG * chromaGate);
  float cs = sin(hueRad);
  float cc = cos(hueRad);
  vec2 rotated = vec2(lab.y * cc - lab.z * cs, lab.y * cs + lab.z * cc);
  rotated *= (1.0 + (sat / 100.0) * chromaGate);

  // Gated like hue/sat: a grey has no hue, so its lightness must not follow a band.
  float newL = lab.x * (1.0 + 0.5 * (lum / 100.0) * chromaGate);
  vec3 rgb = oklabToLinear(vec3(newL, rotated));
  outColor = vec4(max(rgb, vec3(0.0)), color.a);
}
