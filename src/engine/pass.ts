/**
 * A single full-screen GPU pass: one fragment shader drawn over a triangle that
 * covers the whole target. Every adjustment in the render chain is a `Pass`.
 *
 * Shader contract: read the previous result from `sampler2D u_input` at
 * `in vec2 v_uv`, write `out vec4 outColor`.
 */
import type { RenderTarget } from '@/engine/renderTarget';
import { createProgram } from '@/engine/shader';
import { SHADERS } from '@/engine/shaders';

/** A uniform value: scalar, boolean, or a flat list of components (vectors, matrices). */
export type UniformValue = number | boolean | readonly number[] | Float32Array;

export type Uniforms = Readonly<Record<string, UniformValue>>;

/** An extra sampler bound to a higher texture unit (the split composite's second input). */
export interface ExtraTexture {
  /** The sampler uniform name in the shader. */
  name: string;
  texture: WebGLTexture;
  /** Texture unit (>= 1; unit 0 is `u_input`). */
  unit: number;
  /** Bind target, e.g. `gl.TEXTURE_3D` for a LUT. Defaults to `gl.TEXTURE_2D`. */
  target?: number;
}

interface UniformInfo {
  location: WebGLUniformLocation;
  type: number;
}

/** Texture unit the pass input is bound to. */
const INPUT_TEXTURE_UNIT = 0;

/** `u_uvTransform` that samples the input 1:1 (scale 1, offset 0). */
export const IDENTITY_UV_TRANSFORM: readonly number[] = [1, 1, 0, 0];

function collectUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): Map<string, UniformInfo> {
  const uniforms = new Map<string, UniformInfo>();
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let index = 0; index < count; index++) {
    const info = gl.getActiveUniform(program, index);
    const location = info && gl.getUniformLocation(program, info.name);
    // Array uniforms are reported as "name[0]"; callers use the bare name.
    if (info && location) {
      uniforms.set(info.name.replace(/\[0\]$/, ''), { location, type: info.type });
    }
  }
  return uniforms;
}

export class Pass {
  private readonly program: WebGLProgram;
  private readonly uniforms: ReadonlyMap<string, UniformInfo>;

  /**
   * Compiles the pass. Do this once per pass, not per frame.
   *
   * @param gl The context to compile in.
   * @param name Identifies the pass in error messages.
   * @param fragmentSource GLSL ES 3.00 following the shader contract above.
   * @throws {ShaderError} If the shader fails to compile or link.
   */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly name: string,
    fragmentSource: string,
  ) {
    this.program = createProgram(gl, name, SHADERS.fullscreenVert, fragmentSource);
    this.uniforms = collectUniforms(gl, this.program);
  }

  /**
   * Draws the pass.
   *
   * @param input Texture read as `u_input`.
   * @param output Target to draw into, or `null` for the canvas.
   * @param uniforms Values for the shader's uniforms. Names the shader does not
   *   use are ignored: drivers strip uniforms that do not affect the output, and
   *   which ones they strip varies between GPUs.
   * @throws {Error} If `input` is also the output's texture (a GPU feedback loop).
   * @throws {TypeError} If a uniform value has the wrong shape for its GLSL type.
   */
  run(
    input: WebGLTexture,
    output: RenderTarget | null,
    uniforms: Uniforms = {},
    extraTextures: readonly ExtraTexture[] = [],
  ): void {
    const gl = this.gl;
    if (output?.texture === input) {
      throw new Error(`Pass "${this.name}" cannot read from and write to the same texture.`);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, output?.framebuffer ?? null);
    gl.viewport(
      0,
      0,
      output?.width ?? gl.drawingBufferWidth,
      output?.height ?? gl.drawingBufferHeight,
    );
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0 + INPUT_TEXTURE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, input);
    this.setUniform('u_input', INPUT_TEXTURE_UNIT);

    for (const extra of extraTextures) {
      gl.activeTexture(gl.TEXTURE0 + extra.unit);
      gl.bindTexture(extra.target ?? gl.TEXTURE_2D, extra.texture);
      this.setUniform(extra.name, extra.unit);
    }

    this.setUniform('u_flipY', output === null);
    // Uniforms persist per program, so reset the view transform on every draw;
    // otherwise an export after an on-screen render would inherit the zoom.
    this.setUniform('u_uvTransform', IDENTITY_UV_TRANSFORM);
    for (const [name, value] of Object.entries(uniforms)) this.setUniform(name, value);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    for (const extra of extraTextures) {
      gl.activeTexture(gl.TEXTURE0 + extra.unit);
      gl.bindTexture(extra.target ?? gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0 + INPUT_TEXTURE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Frees the GPU program. The pass must not be used afterwards. */
  dispose(): void {
    this.gl.deleteProgram(this.program);
  }

  private setUniform(name: string, value: UniformValue): void {
    const info = this.uniforms.get(name);
    if (!info) return;
    const { gl } = this;
    const { location, type } = info;

    switch (type) {
      case gl.FLOAT:
        if (typeof value === 'number') gl.uniform1f(location, value);
        else gl.uniform1fv(location, this.components(name, value, 1));
        return;
      case gl.FLOAT_VEC2:
        return gl.uniform2fv(location, this.components(name, value, 2));
      case gl.FLOAT_VEC3:
        return gl.uniform3fv(location, this.components(name, value, 3));
      case gl.FLOAT_VEC4:
        return gl.uniform4fv(location, this.components(name, value, 4));
      case gl.FLOAT_MAT3:
        return gl.uniformMatrix3fv(location, false, this.components(name, value, 9));
      case gl.INT:
      case gl.BOOL:
      case gl.SAMPLER_2D:
      case gl.SAMPLER_3D:
        return gl.uniform1i(location, this.integer(name, value));
      default:
        throw new TypeError(
          `Pass "${this.name}": uniform "${name}" has unsupported GLSL type 0x${type.toString(16)}.`,
        );
    }
  }

  /** Validates a vector/matrix value: a non-empty whole multiple of `size` components. */
  private components(name: string, value: UniformValue, size: number): Float32Array | number[] {
    const isList = typeof value === 'object';
    if (!isList || value.length === 0 || value.length % size !== 0) {
      throw new TypeError(
        `Pass "${this.name}": uniform "${name}" needs a multiple of ${size} components.`,
      );
    }
    return value instanceof Float32Array ? value : [...value];
  }

  private integer(name: string, value: UniformValue): number {
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (typeof value === 'number') return Math.trunc(value);
    throw new TypeError(`Pass "${this.name}": uniform "${name}" needs a number or boolean.`);
  }
}
