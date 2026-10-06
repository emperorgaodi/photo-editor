#version 300 es
// Perspective transform (#81): vertical/horizontal keystone, fine rotation,
// aspect, scale and offset. UV-remap pass; runs after geometry, before tonal.
precision highp float;
precision highp sampler2D;

uniform sampler2D u_input;
// Vertical keystone [-100..100]: >0 widens the top (corrects leaning-back buildings).
uniform float u_perspV;
// Horizontal keystone [-100..100]: >0 widens the left side.
uniform float u_perspH;
// Fine rotation in degrees [-45..45].
uniform float u_perspRotate;
// Aspect stretch [-100..100]: >0 stretches the image taller.
uniform float u_perspAspect;
// Scale offset [-50..50]: 0 = 100%, positive = zoom in.
uniform float u_perspScale;
// Horizontal offset [-100..100].
uniform float u_perspX;
// Vertical offset [-100..100].
uniform float u_perspY;

in vec2 v_uv;
out vec4 outColor;

const float PI = 3.14159265359;

void main() {
  vec2 uv = v_uv - 0.5; // center on origin

  // Scale: perspScale 0 = no change, +50 = 2× zoom-in (source shrinks)
  float s = 1.0 / max(0.01, 1.0 + u_perspScale * 0.01);
  uv *= s;

  // Aspect: stretch height
  uv.y /= max(0.01, 1.0 + u_perspAspect * 0.01);

  // Fine rotation
  float angle = u_perspRotate * (PI / 180.0);
  float c = cos(angle);
  float sc = sin(angle);
  uv = vec2(c * uv.x + sc * uv.y, -sc * uv.x + c * uv.y);

  // Offset
  uv -= vec2(u_perspX * 0.01, u_perspY * 0.01);

  // Back to 0..1 for keystone
  uv += 0.5;

  // Vertical keystone: scale each row's x-extent linearly with y position
  float vk = u_perspV * 0.01;
  float rowScale = 1.0 + vk * (uv.y - 0.5) * 2.0;
  if (abs(rowScale) > 0.001) uv.x = (uv.x - 0.5) / rowScale + 0.5;

  // Horizontal keystone: scale each column's y-extent linearly with x position
  float hk = u_perspH * 0.01;
  float colScale = 1.0 + hk * (uv.x - 0.5) * 2.0;
  if (abs(colScale) > 0.001) uv.y = (uv.y - 0.5) / colScale + 0.5;

  // Outside bounds → black
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    outColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  outColor = texture(u_input, uv);
}
