import type { Attachment } from '../effects/attachments';
import { effectFragment, uniformValue, type EffectDef } from '../effects/effect';
import type { PixelRect } from './geometry';
import { createProgram } from './gl';
import { COPY_FRAGMENT, GRID_VERTEX } from './shaders';
import { PICTURE_UNIT, type DrawTarget, type PictureTarget, type TargetPool } from './targets';

export interface PassInput {
  /** Device pixels from the picture's top left to the effect's `pos` (0, 0). */
  insetX: number;
  insetY: number;
  /** Device pixels per font pixel. */
  scale: number;
  /** The effect's `u_size`. */
  fontWidth: number;
  fontHeight: number;
  /** Null when the picture is not one layer. */
  cells: WebGLTexture | null;
  lookup: WebGLTexture | null;
  sheet: WebGLTexture | null;
  /** `performance.now()` at the start of the draw. */
  time: number;
}

/** Runs effects over offscreen pictures. It sets all the GL state it needs, and leaves it changed. */
export interface EffectPasses {
  /** Compile an effect ahead of its first draw. Throws with its name on a GLSL error. */
  compile(def: EffectDef): void;
  /** Takes over `source`; release the result instead. */
  run(source: PictureTarget, chain: readonly Attachment[], input: PassInput): PictureTarget;
  /** Draw a picture at its place on another target. `scissor` is in canvas pixels. */
  copy(source: PictureTarget, target: DrawTarget, opacity: number, blend: boolean, scissor: PixelRect | null): void;
  destroy(): void;
}

interface Compiled {
  program: WebGLProgram;
  /** Every active uniform by name. */
  locations: ReadonlyMap<string, WebGLUniformLocation>;
}

export function createEffectPasses(gl: WebGL2RenderingContext, pool: TargetPool): EffectPasses {
  /** By source, so equal effects share one. Null: it failed, and that was logged. */
  const programs = new Map<string, Compiled | null>();

  const build = (fragment: string): Compiled | null => {
    const program = createProgram(gl, GRID_VERTEX, fragment);
    if (!program) return null;
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    const locations = new Map<string, WebGLUniformLocation>();
    for (let i = 0; i < count; i++) {
      const name = gl.getActiveUniform(program, i)?.name;
      const location = name === undefined ? null : gl.getUniformLocation(program, name);
      if (name !== undefined && location) locations.set(name, location);
    }
    return { program, locations };
  };

  const copyProgram = build(COPY_FRAGMENT);

  // What effects read as cells when there is no layer. New textures are all zero.
  const emptyCells = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, emptyCells);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, 1, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

  const compile = (def: EffectDef): void => {
    const source = effectFragment(def);
    if (programs.get(source)) return;
    let built: Compiled | null;
    try {
      built = build(source);
    } catch (error) {
      throw new Error(`Effect "${def.name}": ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    if (built) programs.set(source, built);
  };

  const programFor = (def: EffectDef): Compiled | null => {
    const source = effectFragment(def);
    if (!programs.has(source)) {
      try {
        compile(def);
      } catch (error) {
        console.error(error);
        programs.set(source, null);
      }
    }
    return programs.get(source) ?? null;
  };

  const bindTo = (target: DrawTarget): void => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.viewport(0, 0, target.width, target.height);
  };
  const setFloats = ({ locations }: Compiled, name: string, values: readonly number[]): void => {
    const location = locations.get(name);
    if (!location) return; // the shader doesn't use it
    if (values.length === 1) gl.uniform1f(location, values[0]);
    else if (values.length === 2) gl.uniform2fv(location, values);
    else if (values.length === 3) gl.uniform3fv(location, values);
    else gl.uniform4fv(location, values);
  };
  /** Always every sampler: two of different types on one unit make the draw fail. */
  const bindTextures = ({ locations }: Compiled, textures: Record<string, [number, WebGLTexture | null]>): void => {
    for (const [name, [unit, texture]] of Object.entries(textures)) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const location = locations.get(name);
      if (location) gl.uniform1i(location, unit);
    }
  };
  const drawQuad = (): void => {
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  };

  return {
    compile,

    run(source, chain, input) {
      let picture = source;
      for (const attachment of chain) {
        const compiled = programFor(attachment.def);
        if (!compiled) continue;
        const { x, y, width, height } = picture;
        const next = pool.acquire(x, y, width, height);
        if (!next) continue;
        bindTo(next);
        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.BLEND); // each pass replaces the picture
        gl.useProgram(compiled.program);
        bindTextures(compiled, {
          u_cells: [0, input.cells ?? emptyCells],
          u_lookup: [1, input.lookup],
          u_atlas: [2, input.sheet],
          u_picture: [PICTURE_UNIT, picture.texture],
        });
        attachment.startedAt ??= input.time;
        setFloats(compiled, 'u_rect', [0, 0, width, height]);
        setFloats(compiled, 'u_target', [width, height]);
        setFloats(compiled, 'u_inset', [input.insetX, input.insetY]);
        setFloats(compiled, 'u_scale', [input.scale]);
        setFloats(compiled, 'u_size', [input.fontWidth, input.fontHeight]);
        setFloats(compiled, 'u_time', [(input.time - attachment.startedAt) / 1000]);
        for (const [name, value] of Object.entries(attachment.handle.params)) {
          setFloats(compiled, name, uniformValue(value));
        }
        drawQuad();
        pool.release(picture);
        picture = next;
      }
      return picture;
    },

    copy(source, target, opacity, blend, scissor) {
      if (!copyProgram) return; // the context was lost while building
      const { program, locations } = copyProgram;
      bindTo(target);
      if (scissor) {
        gl.enable(gl.SCISSOR_TEST);
        const top = scissor.y - target.y;
        gl.scissor(scissor.x - target.x, target.height - top - scissor.height, scissor.width, scissor.height);
      } else gl.disable(gl.SCISSOR_TEST);
      if (blend) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else gl.disable(gl.BLEND);
      gl.useProgram(program);
      bindTextures(copyProgram, { u_picture: [PICTURE_UNIT, source.texture] });
      const x = source.x - target.x;
      const y = source.y - target.y;
      setFloats(copyProgram, 'u_rect', [x, y, source.width, source.height]);
      setFloats(copyProgram, 'u_target', [target.width, target.height]);
      setFloats(copyProgram, 'u_opacity', [opacity]);
      gl.uniform2i(locations.get('u_origin') ?? null, x, y);
      gl.uniform1i(locations.get('u_targetHeight') ?? null, target.height);
      drawQuad();
    },

    destroy() {
      for (const compiled of programs.values()) if (compiled) gl.deleteProgram(compiled.program);
      programs.clear();
      if (copyProgram) gl.deleteProgram(copyProgram.program);
      gl.deleteTexture(emptyCells);
    },
  };
}
