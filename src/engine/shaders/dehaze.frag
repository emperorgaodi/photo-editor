#version 300 es
// Dehaze (dark-channel prior), in linear light. `u_haze` is the blurred dark
// channel (min of r,g,b) — an estimate of the atmospheric veil. Positive amounts
// remove haze by inverting the haze model I = J·t + A·(1−t) with A ≈ 1 (bright
// haze): J = (I − 1)/t + 1, where transmission t shrinks where the veil is
// thick, stretching those tones back apart. Negative amounts add veil.
// A documented approximation, not a physically-calibrated model.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform sampler2D u_haze; // blurred dark channel in .r
uniform float u_amount;   // -100..100
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 color = texture(u_input, v_uv);
  float veil = texture(u_haze, v_uv).r;

  // Transmission: 1 = clear, smaller = hazier. Clamp so the recovery stays bounded.
  float t = clamp(1.0 - (u_amount / 100.0) * veil, 0.15, 3.0);
  vec3 recovered = (color.rgb - 1.0) / t + 1.0;

  outColor = vec4(clamp(recovered, vec3(0.0), vec3(4.0)), color.a);
}
