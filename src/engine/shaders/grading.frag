#version 300 es
// Colour grading (#59) — three blend models, selected by u_model:
//   0 = Perceptual: shift hue/chroma in OKLCH, luminance preserved (original behaviour)
//   1 = Classic: lift/gamma/gain RGB offsets (traditional split-toning)
//   2 = Light: additive tinted light in linear (`rgb += tint * weight`)
// Three tonal regions — shadows, midtones, highlights — weighted by OKLab lightness.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec3 u_hue; // shadows, midtones, highlights hue in degrees (0..360)
uniform vec3 u_sat; // 0..100 tint strength per region
uniform vec3 u_lum; // -100..100 luminance per region
uniform int  u_model; // 0=Perceptual, 1=Classic, 2=Light
in vec2 v_uv;
out vec4 outColor;

const float SAT_MAX  = 0.12;  // OKLab a/b offset at sat 100 (Perceptual)
const float LUM_MAX  = 0.25;  // OKLab L offset at lum +/-100
const float LIFT_MAX = 0.04;  // linear RGB lift at sat 100 (Classic)
const float LITE_MAX = 0.08;  // linear light injection at sat 100 (Light)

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
  return vec3(
    4.0767416621 * cube(l_) - 3.3077115913 * cube(m_) + 0.2309699292 * cube(s_),
    -1.2684380046 * cube(l_) + 2.6097574011 * cube(m_) - 0.3413193965 * cube(s_),
    -0.0041960863 * cube(l_) - 0.7034186147 * cube(m_) + 1.7076147010 * cube(s_));
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 lab = linearToOklab(color.rgb);
  float L = clamp(lab.x, 0.0, 1.0);

  // Smooth region weights from lightness (shadows / midtones / highlights).
  float wShadow = pow(1.0 - L, 2.0);
  float wHigh   = pow(L, 2.0);
  float wMid    = max(0.0, 1.0 - wShadow - wHigh);
  vec3  w       = vec3(wShadow, wMid, wHigh);

  vec3 rgb = color.rgb;

  if (u_model == 0) {
    // ---- Perceptual: shift hue/chroma in OKLCH, preserve luminance ----
    vec2 ab = lab.yz;
    float dL = 0.0;
    for (int i = 0; i < 3; i++) {
      float rad = radians(u_hue[i]);
      vec2 dir = vec2(cos(rad), sin(rad));
      ab += w[i] * (u_sat[i] / 100.0) * SAT_MAX * dir;
      dL += w[i] * (u_lum[i] / 100.0) * LUM_MAX;
    }
    rgb = oklabToLinear(vec3(clamp(L + dL, 0.0, 1.0), ab));

  } else if (u_model == 1) {
    // ---- Classic: lift/gamma/gain RGB offsets (traditional split-toning) ----
    for (int i = 0; i < 3; i++) {
      if (u_sat[i] == 0.0) continue;
      float rad = radians(u_hue[i]);
      // Hue -> unit-energy RGB tint via circular decomposition.
      vec3 tint = vec3(
        0.5 + 0.5 * cos(rad),
        0.5 + 0.5 * cos(rad - 2.094395),
        0.5 + 0.5 * cos(rad + 2.094395));
      tint = normalize(tint);
      float strength = w[i] * (u_sat[i] / 100.0) * LIFT_MAX;
      float lumShift = w[i] * (u_lum[i] / 100.0) * LIFT_MAX;
      rgb += strength * tint + lumShift;
    }

  } else {
    // ---- Light: additive tinted light (brightens as it tints) ----
    for (int i = 0; i < 3; i++) {
      if (u_sat[i] == 0.0) continue;
      float rad = radians(u_hue[i]);
      vec3 tint = vec3(
        0.5 + 0.5 * cos(rad),
        0.5 + 0.5 * cos(rad - 2.094395),
        0.5 + 0.5 * cos(rad + 2.094395));
      float strength = w[i] * (u_sat[i] / 100.0) * LITE_MAX;
      rgb += strength * tint;
      // Apply luminance shift in OKLab for perceptual consistency.
      float lumShift = w[i] * (u_lum[i] / 100.0) * LUM_MAX;
      if (lumShift != 0.0) {
        vec3 labOut = linearToOklab(max(rgb, vec3(0.0)));
        labOut.x = clamp(labOut.x + lumShift, 0.0, 1.0);
        rgb = oklabToLinear(labOut);
      }
    }
  }

  outColor = vec4(max(rgb, vec3(0.0)), color.a);
}
