/** GLSL sources, bundled as plain strings through Vite's `?raw` import suffix. */
import fullscreenVert from '@/engine/shaders/fullscreen.vert?raw';
import passthroughFrag from '@/engine/shaders/passthrough.frag?raw';

export const SHADERS = {
  fullscreenVert,
  passthroughFrag,
} as const;
