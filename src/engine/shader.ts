/** Compiles and links GPU programs, turning driver failures into typed errors. */
import { ShaderError, type ShaderStage } from '@/engine/errors';

function compile(
  gl: WebGL2RenderingContext,
  passName: string,
  stage: Exclude<ShaderStage, 'link'>,
  source: string,
): WebGLShader {
  const shader = gl.createShader(stage === 'vertex' ? gl.VERTEX_SHADER : gl.FRAGMENT_SHADER);
  if (!shader) throw new ShaderError(passName, stage, 'The GPU could not allocate a shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? '';
    gl.deleteShader(shader);
    throw new ShaderError(passName, stage, log);
  }
  return shader;
}

/**
 * Builds a program from vertex and fragment GLSL.
 *
 * @param passName Used only in error messages.
 * @throws {ShaderError} With the driver's log if compilation or linking fails.
 */
export function createProgram(
  gl: WebGL2RenderingContext,
  passName: string,
  vertexSource: string,
  fragmentSource: string,
): WebGLProgram {
  const vertex = compile(gl, passName, 'vertex', vertexSource);
  let fragment: WebGLShader;
  try {
    fragment = compile(gl, passName, 'fragment', fragmentSource);
  } catch (error) {
    gl.deleteShader(vertex);
    throw error;
  }

  const program = gl.createProgram();
  if (!program) throw new ShaderError(passName, 'link', 'The GPU could not allocate a program.');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  // Shaders are no longer needed once linked (or once linking has failed).
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? '';
    gl.deleteProgram(program);
    throw new ShaderError(passName, 'link', log);
  }
  return program;
}
