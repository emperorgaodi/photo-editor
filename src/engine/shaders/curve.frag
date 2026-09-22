#version 300 es
// Master tone curve: remaps every channel through a 256-entry LUT built from the
// user's control points (edits/curve.ts, monotone cubic). Applied in linear
// light as a documented approximation — a perceptual/gamma-space curve is the
// refinement. The renderer skips this pass for an identity curve, so headroom
// above 1.0 is preserved whenever the curve is unused.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform sampler2D u_curveLut; // 256x1 RGBA: R/G/B hold each channel's mapped curve
in vec2 v_uv;
out vec4 outColor;

// Map a 0..1 value to the centre of its LUT texel (256 texels, linear-filtered).
float lutU(float v) {
  return (clamp(v, 0.0, 1.0) * 255.0 + 0.5) / 256.0;
}

void main() {
  vec4 color = texture(u_input, v_uv);
  // Each channel is looked up at its own value in its own LUT channel, so the
  // master (RGB) and per-channel R/G/B curves are all baked into one texture.
  float r = texture(u_curveLut, vec2(lutU(color.r), 0.5)).r;
  float g = texture(u_curveLut, vec2(lutU(color.g), 0.5)).g;
  float b = texture(u_curveLut, vec2(lutU(color.b), 0.5)).b;
  outColor = vec4(r, g, b, color.a);
}
