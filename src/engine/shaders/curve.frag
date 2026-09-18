#version 300 es
// Master tone curve: remaps every channel through a 256-entry LUT built from the
// user's control points (edits/curve.ts, monotone cubic). Applied in linear
// light as a documented approximation — a perceptual/gamma-space curve is the
// refinement. The renderer skips this pass for an identity curve, so headroom
// above 1.0 is preserved whenever the curve is unused.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform sampler2D u_curveLut; // 256x1, curve(v) stored in every channel
in vec2 v_uv;
out vec4 outColor;

// Map a 0..1 value to the centre of its LUT texel (256 texels, linear-filtered).
float applyCurve(float v) {
  float u = (clamp(v, 0.0, 1.0) * 255.0 + 0.5) / 256.0;
  return texture(u_curveLut, vec2(u, 0.5)).r;
}

void main() {
  vec4 color = texture(u_input, v_uv);
  outColor = vec4(applyCurve(color.r), applyCurve(color.g), applyCurve(color.b), color.a);
}
