#version 300 es
// Red-eye correction (#75): within a circular disc, desaturate the red channel
// and replace it with the grey luminance, then darken by u_darken.
precision highp float;
uniform sampler2D u_input;
uniform vec2 u_center;   // normalised image coords (0..1)
uniform float u_radius;  // normalised image units
uniform float u_darken;  // 0..1 correction strength
uniform vec2 u_aspect;   // vec2(width/height, 1.0) for circular test in UV space
in vec2 v_uv;
out vec4 outColor;

void main() {
  vec4 c = texture(u_input, v_uv);
  // Aspect-correct distance so a radius of 0.1 is circular regardless of image shape.
  vec2 d = (v_uv - u_center) * u_aspect;
  float dist = length(d);
  if (dist >= u_radius) { outColor = c; return; }
  // Soft feather at the disc edge.
  float t = 1.0 - smoothstep(u_radius * 0.8, u_radius, dist);
  // Replace red with the green-blue luminance proxy, then darken.
  float grey = 0.587 * c.g + 0.114 * c.b; // rec.601 without red contribution
  float correctedR = mix(c.r, grey * (1.0 - u_darken * 0.5), t * u_darken);
  outColor = vec4(correctedR, c.g, c.b, c.a);
}
