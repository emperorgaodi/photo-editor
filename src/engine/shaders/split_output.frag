#version 300 es
// Before/after split: the output encode, but choosing between two linear inputs
// by a vertical screen-space divider at u_split (0..1 of the drawing buffer).
// Left of the divider shows the "before" texture, right shows "after". Encoding
// and dither match linear_to_srgb.frag.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;   // after (edited), unit 0
uniform sampler2D u_before;  // before (original), unit 1
uniform float u_ditherAmount;
uniform vec3 u_background;
uniform float u_split;         // 0..1 screen fraction
uniform float u_viewportWidth; // drawing buffer width in pixels
in vec2 v_uv;
out vec4 outColor;

vec3 encodeSrgb(vec3 linear) {
  vec3 c = max(linear, 0.0);
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(0.0031308, c));
}

float bayer4(vec2 fragCoord) {
  const mat4 BAYER = mat4(
    0.0, 12.0, 3.0, 15.0,
    8.0, 4.0, 11.0, 7.0,
    2.0, 14.0, 1.0, 13.0,
    10.0, 6.0, 9.0, 5.0
  );
  ivec2 cell = ivec2(mod(fragCoord, 4.0));
  return (BAYER[cell.x][cell.y] + 0.5) / 16.0 - 0.5;
}

void main() {
  bool isInsideImage = all(greaterThanEqual(v_uv, vec2(0.0))) && all(lessThanEqual(v_uv, vec2(1.0)));
  if (!isInsideImage) {
    outColor = vec4(u_background, 1.0);
    return;
  }
  float screenX = gl_FragCoord.x / u_viewportWidth;
  vec4 color = screenX < u_split ? texture(u_before, v_uv) : texture(u_input, v_uv);
  vec3 encoded = encodeSrgb(color.rgb) + bayer4(gl_FragCoord.xy) * u_ditherAmount;
  outColor = vec4(encoded, color.a);
}
