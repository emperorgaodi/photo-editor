#version 300 es
// Highlights and shadows (halo-free), in linear light. The adjustment is weighted
// by a *blurred* luminance guide (u_guide), not the per-pixel value, so the
// weight varies smoothly across high-contrast edges and no halo forms. The two
// most-used tone sliders.
//
//   highlights < 0 recovers the brightest regions, > 0 lifts them.
//   shadows    > 0 opens the darkest regions,      < 0 deepens them.
// Weighted additive shift; a documented approximation, not a Lightroom-exact curve.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
uniform sampler2D u_guide; // blurred Rec.709 luminance in .r
uniform float u_highlights; // -100..100
uniform float u_shadows;    // -100..100
in vec2 v_uv;
out vec4 outColor;

// ponytail: 0.15 matches LR's perceived magnitude; was 0.5 (additive linear shifts are ~3x too strong vs LR's log-space curve)
const float STRENGTH = 0.15;

void main() {
  vec4 color = texture(u_input, v_uv);
  float g = texture(u_guide, v_uv).r;
  float pixelY = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));

  // The blurred guide gives the smooth spatial falloff between regions
  // (edge-preserving); gating by the pixel's own luminance keeps a genuinely
  // dark pixel next to a bright edge from being pulled as if it were a highlight,
  // which is what would otherwise ring across the edge.
  float highWeight = smoothstep(0.25, 0.9, g) * smoothstep(0.2, 0.6, pixelY);
  float lowWeight = (1.0 - smoothstep(0.02, 0.5, g)) * (1.0 - smoothstep(0.4, 0.8, pixelY));

  float shift =
    (u_highlights / 100.0) * STRENGTH * highWeight + (u_shadows / 100.0) * STRENGTH * lowWeight;

  outColor = vec4(max(color.rgb + shift, vec3(0.0)), color.a);
}
