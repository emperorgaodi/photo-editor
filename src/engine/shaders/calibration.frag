#version 300 es
// Calibration: per-primary (R/G/B) hue + saturation shifts, plus shadow tint.
// Matches Lightroom's Camera Calibration panel semantics. Runs in linear light.
// u_shadowTint: -100..100  (negative=green, positive=magenta)
// u_hue[3]:     -100..100  red, green, blue hue shift
// u_sat[3]:     -100..100  red, green, blue saturation
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_shadowTint;  // -100..100
uniform float u_hue[3];      // red, green, blue hue shifts -100..100
uniform float u_sat[3];      // red, green, blue saturation -100..100
in vec2 v_uv;
out vec4 outColor;

// Primary hue centres in OKLCH degrees.
// red≈29, green≈142, blue≈264
const float CENTER[3] = float[3](29.0, 142.0, 264.0);
const float BAND_WIDTH = 70.0;
const float HUE_MAX_DEG = 30.0;

float cube(float x) { return x * x * x; }

vec3 linearToOklab(vec3 c) {
  float l = 0.4122214708*c.r + 0.5363325363*c.g + 0.0514459929*c.b;
  float m = 0.2119034982*c.r + 0.6806995451*c.g + 0.1073969566*c.b;
  float s = 0.0883024619*c.r + 0.2817188376*c.g + 0.6299787005*c.b;
  float l_ = pow(max(l,0.0),1.0/3.0);
  float m_ = pow(max(m,0.0),1.0/3.0);
  float s_ = pow(max(s,0.0),1.0/3.0);
  return vec3(
    0.2104542553*l_ + 0.7936177850*m_ - 0.0040720468*s_,
    1.9779984951*l_ - 2.4285922050*m_ + 0.4505937099*s_,
    0.0259040371*l_ + 0.7827717662*m_ - 0.8086757660*s_);
}

vec3 oklabToLinear(vec3 lab) {
  float l_ = lab.x + 0.3963377774*lab.y + 0.2158037573*lab.z;
  float m_ = lab.x - 0.1055613458*lab.y - 0.0638541728*lab.z;
  float s_ = lab.x - 0.0894841775*lab.y - 1.2914855480*lab.z;
  float l = cube(l_); float m = cube(m_); float s = cube(s_);
  return vec3(
    4.0767416621*l - 3.3077115913*m + 0.2309699292*s,
   -1.2684380046*l + 2.6097574011*m - 0.3413193965*s,
   -0.0041960863*l - 0.7034186147*m + 1.7076147010*s);
}

float hueDistance(float a, float b) {
  float d = abs(a-b); return min(d, 360.0-d);
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 lab = linearToOklab(color.rgb);
  float chroma = length(lab.yz);
  float hueDeg = degrees(atan(lab.z, lab.y));
  if (hueDeg < 0.0) hueDeg += 360.0;
  float lum = lab.x;

  // Shadow tint: green-magenta push weighted by darkness.
  // Positive tint = magenta (pushes +z in oklab); negative = green.
  float shadowWeight = clamp(1.0 - lum * 2.5, 0.0, 1.0);
  lab.z += (u_shadowTint / 100.0) * 0.02 * shadowWeight;

  // Per-primary hue/sat — blend weights by hue proximity.
  float weights[3];
  float total = 0.0;
  for (int i = 0; i < 3; i++) {
    float w = max(0.0, 1.0 - hueDistance(hueDeg, CENTER[i]) / BAND_WIDTH);
    w = w * w;
    weights[i] = w;
    total += w;
  }

  if (total > 0.0) {
    float hueShift = 0.0;
    float satShift = 0.0;
    for (int i = 0; i < 3; i++) {
      float wn = weights[i] / total;
      hueShift += wn * u_hue[i];
      satShift += wn * u_sat[i];
    }
    float chromaGate = clamp(chroma / 0.05, 0.0, 1.0);
    float hueRad = radians((hueShift / 100.0) * HUE_MAX_DEG * chromaGate);
    float cs = sin(hueRad); float cc = cos(hueRad);
    vec2 rotated = vec2(lab.y*cc - lab.z*cs, lab.y*cs + lab.z*cc);
    rotated *= (1.0 + (satShift / 100.0) * chromaGate);
    lab.yz = rotated;
  }

  vec3 rgb = oklabToLinear(lab);
  outColor = vec4(max(rgb, vec3(0.0)), color.a);
}
