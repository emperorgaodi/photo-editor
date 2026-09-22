#version 300 es
// Noise reduction: a single 3x3 bilateral filter in linear light. Neighbours are
// averaged, but each is weighted down the more its colour differs from the centre,
// so flat areas smooth while edges are preserved. u_amount raises both the blend
// toward the filtered result and the colour tolerance (stronger denoise).
// ponytail: fixed 3x3 (O(9)) single pass — good for grain/sensor noise, not a
// multi-scale wavelet denoiser. A documented approximation.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec2 u_texel;   // 1/width, 1/height of this pass's target
uniform float u_amount; // 0..100
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 center = texture(u_input, v_uv);
  float a = u_amount / 100.0;

  // Colour tolerance grows with amount: small differences always pass, larger
  // ones only at high strength. Keeps a floor so amount>0 always does something.
  float sigma = mix(0.02, 0.20, a);
  float inv2Sigma2 = 1.0 / (2.0 * sigma * sigma);

  vec3 sum = vec3(0.0);
  float weightSum = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 uv = v_uv + vec2(float(dx), float(dy)) * u_texel;
      vec3 neighbour = texture(u_input, uv).rgb;
      vec3 diff = neighbour - center.rgb;
      float dist2 = dot(diff, diff);
      float w = exp(-dist2 * inv2Sigma2);
      sum += neighbour * w;
      weightSum += w;
    }
  }

  vec3 filtered = sum / weightSum;
  outColor = vec4(mix(center.rgb, filtered, a), center.a);
}
