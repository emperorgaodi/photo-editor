#version 300 es
// Full-screen triangle generated from gl_VertexID, so no vertex buffers are needed.
// UV corners (0,0), (2,0), (0,2) form one oversized triangle that covers the
// target once clipped; v_uv is exactly (x + 0.5) / width at each pixel centre.

// Offscreen targets keep image row 0 at texture row 0. The canvas's row 0 is its
// bottom edge, so the final pass to the canvas flips vertically.
uniform bool u_flipY;

// Maps the target's UV (top-left origin when drawing to the canvas) into the
// input's UV: xy = scale, zw = offset. Pass.run resets it to identity (1,1,0,0)
// on every draw; only the on-screen view supplies a real zoom/pan transform.
uniform vec4 u_uvTransform;

out vec2 v_uv;

void main() {
  vec2 corner = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vec2 targetUv = vec2(corner.x, u_flipY ? 1.0 - corner.y : corner.y);
  v_uv = targetUv * u_uvTransform.xy + u_uvTransform.zw;
  gl_Position = vec4(corner * 2.0 - 1.0, 0.0, 1.0);
}
