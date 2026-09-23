#version 300 es
// Retouch spot: copy a source patch into a destination disc (clone), optionally
// shifting it to match the destination's surroundings (heal). Runs on the linear
// image after geometry, before every tonal pass, so later adjustments treat the
// patched pixels as real. Coords are normalised displayed-image space (like the
// masks). The disc is aspect-corrected so it is round on screen.
//
// Heal correction is a cheap Poisson approximation: shift the cloned patch by the
// difference in mean colour between an 8-tap ring around the destination and the
// same ring around the source. Good enough for dust/blemishes; a real Poisson
// solve is the upgrade.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform vec2 u_dst; // destination centre (uv)
uniform float u_radius; // disc radius (aspect-corrected uv units)
uniform vec2 u_src; // source centre (uv)
uniform float u_feather; // 0..1 edge softness
uniform float u_opacity; // 0..1
uniform float u_aspect; // width / height
uniform bool u_heal;
in vec2 v_uv;
out vec4 outColor;

// Distance vector with x stretched by aspect, so equal radii read as a circle.
vec2 aspVec(vec2 d) {
  return vec2(d.x * u_aspect, d.y);
}

// Mean colour of an 8-tap ring of `radius` around `center` (aspect-corrected).
vec3 ringMean(vec2 center, float radius) {
  vec3 sum = vec3(0.0);
  const int N = 8;
  for (int i = 0; i < N; i++) {
    float a = 6.2831853 * float(i) / float(N);
    vec2 off = vec2(cos(a) / u_aspect, sin(a)) * radius;
    sum += texture(u_input, center + off).rgb;
  }
  return sum / float(N);
}

void main() {
  vec4 base = texture(u_input, v_uv);
  float dist = length(aspVec(v_uv - u_dst)) / max(u_radius, 1e-6);
  if (dist >= 1.0) {
    outColor = base;
    return;
  }
  vec3 copied = texture(u_input, u_src + (v_uv - u_dst)).rgb;
  if (u_heal) {
    copied += ringMean(u_dst, u_radius) - ringMean(u_src, u_radius);
  }
  float inner = 1.0 - clamp(u_feather, 0.0, 1.0);
  float w = (1.0 - smoothstep(inner, 1.0, dist)) * clamp(u_opacity, 0.0, 1.0);
  outColor = vec4(mix(base.rgb, max(copied, 0.0), w), base.a);
}
