#version 300 es
// Exposure then contrast, in linear light. Runs on the working texture before
// the display encode (ARCHITECTURE §2, passes 2–3, contrast half).
//
//   exposure: rgb *= exp2(exposure)        — exposure is in stops (EV).
//   contrast: gamma about 0.18 linear grey — slope = exp2(contrast / 100):
//             > 1 steepens (more contrast), < 1 flattens, exactly identity at 0.
//             Values below the pivot darken and above it brighten, symmetrically
//             in log space. A true shouldered sigmoid (roll-off at the extremes)
//             is a later refinement; this is the plausible first approximation.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_exposure; // stops
uniform float u_contrast; // -100..100
in vec2 v_uv;
out vec4 outColor;

const float CONTRAST_PIVOT = 0.18;

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 rgb = color.rgb * exp2(u_exposure);
  if (u_contrast != 0.0) {
    float slope = exp2(u_contrast / 100.0);
    rgb = CONTRAST_PIVOT * pow(max(rgb / CONTRAST_PIVOT, vec3(0.0)), vec3(slope));
  }
  outColor = vec4(rgb, color.a);
}
