/**
 * Golden-pixel tests for the render engine, run in real headless Chromium
 * (Vitest browser mode, see docs/adr/003). jsdom has no WebGL.
 */
import { afterEach, describe, expect, test } from 'vitest';
import { ShaderError, TextureTooLargeError } from '@/engine/errors';
import { createGlContext, type GlContext } from '@/engine/glContext';
import { Pass } from '@/engine/pass';
import { Pipeline } from '@/engine/pipeline';
import { createRenderTarget, PingPong, readFloat, readRgba8 } from '@/engine/renderTarget';
import { SHADERS } from '@/engine/shaders';
import { createTexture } from '@/engine/texture';

const SIZE = 4;
/** The tolerance the acceptance criteria allow: ±1/255. */
const BYTE_TOLERANCE = 1;

const INVERT_FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_input;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec4 color = texture(u_input, v_uv);
  outColor = vec4(1.0 - color.rgb, color.a);
}`;

const UNIFORM_PROBE_FRAG = `#version 300 es
precision highp float;
uniform float u_scalar;
uniform vec3 u_vector;
uniform bool u_flag;
uniform int u_count;
out vec4 outColor;
void main() {
  outColor = vec4(u_vector * u_scalar, u_flag ? float(u_count) / 255.0 : 0.0);
}`;

/** A 4×4 pattern where every pixel and every channel is distinct. */
function testPattern(): Uint8Array<ArrayBuffer> {
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      pixels.set([10 + x * 60, 20 + y * 60, 30 + (x + y) * 25, 255], (y * SIZE + x) * 4);
    }
  }
  return pixels;
}

/** Reverses row order: the canvas's row 0 is its bottom, an image's row 0 is its top. */
function flipRows(pixels: Uint8Array, width: number, height: number): Uint8Array {
  const flipped = new Uint8Array(pixels.length);
  const rowBytes = width * 4;
  for (let y = 0; y < height; y++) {
    flipped.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), (height - 1 - y) * rowBytes);
  }
  return flipped;
}

function expectBytesClose(actual: ArrayLike<number>, expected: ArrayLike<number>): void {
  expect(actual.length).toBe(expected.length);
  let worst = 0;
  for (let index = 0; index < actual.length; index++) {
    worst = Math.max(worst, Math.abs((actual[index] ?? 0) - (expected[index] ?? 0)));
  }
  expect(worst).toBeLessThanOrEqual(BYTE_TOLERANCE);
}

let current: GlContext | null = null;
const disposers: Array<() => void> = [];

function setup(): GlContext {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  current = createGlContext(canvas);
  return current;
}

function patternTexture(gl: WebGL2RenderingContext): WebGLTexture {
  return createTexture(gl, { width: SIZE, height: SIZE, format: 'rgba8', data: testPattern() });
}

function compile(gl: WebGL2RenderingContext, name: string, source: string): Pass {
  const pass = new Pass(gl, name, source);
  disposers.push(() => pass.dispose());
  return pass;
}

afterEach(() => {
  disposers.splice(0).forEach((dispose) => dispose());
  // Browsers cap live contexts; release each test's context promptly.
  current?.gl.getExtension('WEBGL_lose_context')?.loseContext();
  current = null;
});

describe('createGlContext', () => {
  test('reports usable capabilities', () => {
    const { capabilities } = setup();
    expect(capabilities.maxTextureSize).toBeGreaterThanOrEqual(4096);
    expect(capabilities.renderFormat).toBe(
      capabilities.hasFloatRenderTargets ? 'rgba16f' : 'rgba8',
    );
  });
});

describe('Pass', () => {
  test('passthrough reproduces an 8-bit image exactly', () => {
    const { gl } = setup();
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba8');

    compile(gl, 'passthrough', SHADERS.passthroughFrag).run(patternTexture(gl), target);

    expectBytesClose(readRgba8(gl, target), testPattern());
  });

  test('passthrough into a half-float target keeps values within 1/255', () => {
    const { gl, capabilities } = setup();
    expect(capabilities.hasFloatRenderTargets).toBe(true); // Required on the CI/dev GPUs we test on.
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba16f');

    compile(gl, 'passthrough', SHADERS.passthroughFrag).run(patternTexture(gl), target);

    expectBytesClose(
      Array.from(readFloat(gl, target), (value) => value * 255),
      testPattern(),
    );
  });

  test('draws to the canvas upright (image row 0 at the top)', () => {
    const { gl } = setup();

    compile(gl, 'passthrough', SHADERS.passthroughFrag).run(patternTexture(gl), null);

    expectBytesClose(flipRows(readRgba8(gl, null), SIZE, SIZE), testPattern());
  });

  test('sets float, vector, boolean and integer uniforms, ignoring names the shader lacks', () => {
    const { gl } = setup();
    const source = createTexture(gl, { width: 1, height: 1, format: 'rgba8' });
    const target = createRenderTarget(gl, 1, 1, 'rgba8');

    compile(gl, 'uniform-probe', UNIFORM_PROBE_FRAG).run(source, target, {
      u_scalar: 1,
      u_vector: [0.2, 0.4, 0.6],
      u_flag: true,
      u_count: 128,
      u_notInShader: 42,
    });

    expectBytesClose(readRgba8(gl, target), [51, 102, 153, 128]);
  });

  test('rejects a uniform value of the wrong shape', () => {
    const { gl } = setup();
    const source = createTexture(gl, { width: 1, height: 1, format: 'rgba8' });
    const target = createRenderTarget(gl, 1, 1, 'rgba8');
    const pass = compile(gl, 'uniform-probe', UNIFORM_PROBE_FRAG);

    expect(() => pass.run(source, target, { u_vector: [1, 2] })).toThrow(TypeError);
    expect(() => pass.run(source, target, { u_vector: 1 })).toThrow(/u_vector/);
  });

  test('reports a compile error with the pass name, stage and driver log', () => {
    const { gl } = setup();
    const broken = [
      '#version 300 es',
      'precision highp float;',
      'out vec4 outColor;',
      'void main() { outColor = undefinedThing; }',
    ].join('\n');

    let error: unknown;
    try {
      compile(gl, 'broken', broken);
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(ShaderError);
    expect(error).toMatchObject({ passName: 'broken', stage: 'fragment' });
    expect((error as ShaderError).log).toMatch(/undefinedThing/);
  });

  test('refuses to read and write the same texture', () => {
    const { gl } = setup();
    const target = createRenderTarget(gl, SIZE, SIZE, 'rgba8');
    const pass = compile(gl, 'passthrough', SHADERS.passthroughFrag);

    expect(() => pass.run(target.texture, target)).toThrow(/same texture/);
  });
});

describe('PingPong', () => {
  test('reallocates only when the size changes', () => {
    const { gl, capabilities } = setup();
    const buffers = new PingPong(gl, capabilities.renderFormat);
    disposers.push(() => buffers.dispose());

    expect(buffers.ensureSize(8, 8)).toBe(true);
    expect(buffers.ensureSize(8, 8)).toBe(false);
    expect(buffers.ensureSize(16, 8)).toBe(true);
    expect(buffers.read.width).toBe(16);
  });

  test('swap exchanges the read and write targets', () => {
    const { gl, capabilities } = setup();
    const buffers = new PingPong(gl, capabilities.renderFormat);
    disposers.push(() => buffers.dispose());
    buffers.ensureSize(2, 2);
    const [write, read] = [buffers.write, buffers.read];

    buffers.swap();

    expect(buffers.write).toBe(read);
    expect(buffers.read).toBe(write);
  });

  test('throws a clear error if used before sizing', () => {
    const { gl } = setup();
    expect(() => new PingPong(gl, 'rgba8').read).toThrow(/ensureSize/);
  });
});

describe('Pipeline', () => {
  function pipelineFixture() {
    const context = setup();
    const { gl } = context;
    const pipeline = new Pipeline(context);
    disposers.push(() => pipeline.dispose());
    return {
      gl,
      pipeline,
      source: patternTexture(gl),
      passthrough: compile(gl, 'passthrough', SHADERS.passthroughFrag),
      invert: compile(gl, 'invert', INVERT_FRAG),
    };
  }

  test('chains passes through the ping-pong buffers', () => {
    const { gl, source, invert, pipeline } = pipelineFixture();
    const output = createRenderTarget(gl, SIZE, SIZE, 'rgba8');
    const steps = [{ pass: invert }, { pass: invert }, { pass: invert }];

    pipeline.render({ source, width: SIZE, height: SIZE, steps, output });

    const inverted = testPattern().map((value, index) => (index % 4 === 3 ? value : 255 - value));
    expectBytesClose(readRgba8(gl, output), inverted);
  });

  test('an even number of inversions returns the original, upright on the canvas', () => {
    const { gl, source, invert, passthrough, pipeline } = pipelineFixture();
    const steps = [{ pass: invert }, { pass: invert }, { pass: passthrough }];

    pipeline.render({ source, width: SIZE, height: SIZE, steps });

    expectBytesClose(flipRows(readRgba8(gl, null), SIZE, SIZE), testPattern());
  });

  test('a single step draws straight to the output', () => {
    const { gl, source, passthrough, pipeline } = pipelineFixture();
    const output = createRenderTarget(gl, SIZE, SIZE, 'rgba8');

    pipeline.render({ source, width: SIZE, height: SIZE, steps: [{ pass: passthrough }], output });

    expectBytesClose(readRgba8(gl, output), testPattern());
  });

  test('refuses an empty pass list', () => {
    const { source, pipeline } = pipelineFixture();
    expect(() => pipeline.render({ source, width: SIZE, height: SIZE, steps: [] })).toThrow(
      /at least one pass/,
    );
  });
});

describe('createTexture', () => {
  test('refuses sizes beyond the GPU limit', () => {
    const { gl, capabilities } = setup();
    expect(() =>
      createTexture(gl, { width: capabilities.maxTextureSize + 1, height: 1, format: 'rgba8' }),
    ).toThrow(TextureTooLargeError);
  });
});
