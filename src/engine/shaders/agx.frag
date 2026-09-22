#version 300 es
// AgX filmic look, in linear light. The "minimal AgX" formulation (Troy Sobotka's
// AgX, compact fit by Benjamin Wrensch): an inset matrix, a log2 encode over a
// fixed EV window, a polynomial sigmoid, then the inverse matrix. It gracefully
// desaturates and rolls off very bright colour, avoiding the hue skews of a naive
// tone map. Output is returned to LINEAR (the sigmoid result is sRGB-display, so
// we apply an sRGB-ish decode) because the pipeline's linear->sRGB pass follows.
// A documented approximation, not a colour-managed AgX.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;

const mat3 AGX_INSET = mat3(
  0.842479062253094, 0.0784335999999992, 0.0792237451477643,
  0.0423282422610123, 0.878468636469772, 0.0791661274605434,
  0.0423756549057051, 0.0784336, 0.879142973793104);
const mat3 AGX_OUTSET = mat3(
  1.19687900512017, -0.0980208811401368, -0.0990297440797205,
  -0.0528968517574562, 1.15190312990417, -0.0989611768448433,
  -0.0529716355144438, -0.0980434501171241, 1.15107367264116);
const float MIN_EV = -12.47393;
const float MAX_EV = 4.026069;

vec3 agxSigmoid(vec3 x) {
  // 6th-order polynomial approximation of the AgX contrast sigmoid.
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 +
         0.1191 * x - 0.00232;
}

void main() {
  vec4 color = texture(u_input, v_uv);
  vec3 val = max(color.rgb, vec3(0.0));

  val = AGX_INSET * val;
  val = clamp(log2(max(val, vec3(1e-10))), MIN_EV, MAX_EV);
  val = (val - MIN_EV) / (MAX_EV - MIN_EV);
  val = agxSigmoid(val);          // sRGB-display encoded 0..1
  val = AGX_OUTSET * val;
  val = pow(clamp(val, 0.0, 1.0), vec3(2.2)); // back to linear for the encode pass

  outColor = vec4(val, color.a);
}
