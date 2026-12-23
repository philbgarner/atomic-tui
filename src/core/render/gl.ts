/** Compile and link. Null when the context is lost; throws with the log on any other failure. */
export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram | null {
  // Older browsers give null here while the context is lost.
  const program = gl.createProgram() as WebGLProgram | null;
  if (!program) return null;
  const stages = [
    { name: 'vertex', shader: gl.createShader(gl.VERTEX_SHADER), source: vertex },
    { name: 'fragment', shader: gl.createShader(gl.FRAGMENT_SHADER), source: fragment },
  ];
  for (const { shader, source } of stages) {
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);

  let failure: string | null = null;
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const broken = stages.find(({ shader }) => shader && !gl.getShaderParameter(shader, gl.COMPILE_STATUS));
    failure = broken?.shader
      ? `The ${broken.name} shader failed to compile: ${gl.getShaderInfoLog(broken.shader)}`
      : `The shader program failed to link: ${gl.getProgramInfoLog(program)}`;
  }
  for (const { shader } of stages) gl.deleteShader(shader);

  if (failure === null && !gl.isContextLost()) return program;
  gl.deleteProgram(program);
  if (failure === null || gl.isContextLost()) return null;
  throw new Error(failure);
}
