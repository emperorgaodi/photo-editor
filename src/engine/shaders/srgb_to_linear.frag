#version 300 es
// sRGB-encoded → linear light, using the exact IEC 61966-2-1 piecewise curve.
// Runs once per photo when its pixels are loaded; everything after works in linear.
// Must match srgbToLinear() in engine/colorMath.ts.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;

vec3 decodeSrgb(vec3 encoded) {
  vec3 c = clamp(encoded, 0.0, 1.0);
  vec3 low = c / 12.92;
  vec3 high = pow((c + 0.055) / 1.055, vec3(2.4));
  // The two segments meet at the threshold, so which side it falls on is immaterial.
  return mix(low, high, step(0.04045, c));
}

void main() {
  vec4 color = texture(u_input, v_uv);
  outColor = vec4(decodeSrgb(color.rgb), color.a);
}
