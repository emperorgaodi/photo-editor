#version 300 es
// Vignette in the effects slot (ARCHITECTURE §2, after colour, before the display
// encode), in linear light. Darkens (amount < 0) or lightens (amount > 0) toward
// the frame edges. The falloff follows the frame as an ellipse in UV space;
// roundness morphs that between rounder and boxier via a p-norm.
//
//   midpoint  — radius where the falloff is centred (0 tight … 100 wide)
//   feather   — width of the transition
//   roundness — < 0 boxier (higher p-norm), > 0 rounder
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform float u_amount;    // -100..100
uniform float u_midpoint;  // 0..100
uniform float u_feather;   // 0..100
uniform float u_roundness; // -100..100
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 color = texture(u_input, v_uv);
  if (u_amount == 0.0) {
    outColor = color;
    return;
  }
  vec2 d = abs(v_uv - 0.5) * 2.0; // 0 at centre, 1 at edge midpoints
  // roundness > 0 → p=2 (elliptical); roundness < 0 → higher p (boxier).
  float p = mix(2.0, 5.0, clamp(-u_roundness / 100.0, 0.0, 1.0));
  float dist = pow(pow(d.x, p) + pow(d.y, p), 1.0 / p);

  float mid = mix(0.3, 1.4, u_midpoint / 100.0);
  float feather = max(u_feather / 100.0, 0.001) * 0.8;
  float mask = smoothstep(mid - feather, mid + feather, dist);

  float factor = max(1.0 + (u_amount / 100.0) * mask, 0.0);
  outColor = vec4(color.rgb * factor, color.a);
}
