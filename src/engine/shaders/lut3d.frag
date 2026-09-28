#version 300 es
// Applies a 3D `.cube` LUT as a look pass. Creative LUTs are display-referred, so
// the linear working colour is sRGB-encoded, looked up in the LUT (trilinear via
// the sampler), then decoded back to linear for the pipeline's own display encode.
// Texel-centre correction maps the 0..1 domain onto the sampled grid nodes so the
// endpoints hit the corner entries exactly. A documented approximation.
precision highp float;
precision highp sampler2D;
precision highp sampler3D;

uniform sampler2D u_input;
uniform sampler3D u_lut;
uniform vec3 u_domainMin;
uniform vec3 u_domainMax;
uniform float u_size; // cube edge length N
in vec2 v_uv;
out vec4 outColor;

float toSrgb(float c) {
  c = clamp(c, 0.0, 1.0);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * pow(c, 1.0 / 2.4) - 0.055;
}

float toLinear(float c) {
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 srgb = vec3(toSrgb(color.r), toSrgb(color.g), toSrgb(color.b));

  // Normalise into the LUT's input domain, then map onto texel centres.
  vec3 t = clamp((srgb - u_domainMin) / (u_domainMax - u_domainMin), 0.0, 1.0);
  vec3 uvw = t * ((u_size - 1.0) / u_size) + 0.5 / u_size;

  vec3 looked = texture(u_lut, uvw).rgb;
  vec3 lin = vec3(toLinear(looked.r), toLinear(looked.g), toLinear(looked.b));
  outColor = vec4(lin, color.a);
}
