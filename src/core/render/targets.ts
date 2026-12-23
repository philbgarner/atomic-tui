/** Something to draw into. */
export interface DrawTarget {
  /** Null for the canvas. */
  framebuffer: WebGLFramebuffer | null;
  /** Where its top left is on the canvas, in device pixels, y down. */
  x: number;
  y: number;
  width: number;
  height: number;
}
/** An offscreen picture, premultiplied. Its top row is the last row of the texture. */
export interface PictureTarget extends DrawTarget {
  framebuffer: WebGLFramebuffer;
  texture: WebGLTexture;
}

/** Offscreen pictures, reused from frame to frame. */
export interface TargetPool {
  /** Its content is undefined: clear or cover it. Null when a side is below 1, or when it doesn't fit on the GPU. */
  acquire(x: number, y: number, width: number, height: number): PictureTarget | null;
  release(target: PictureTarget): void;
  /** Delete every target that wasn't acquired since the last call. */
  endFrame(): void;
  destroy(): void;
}

/** The texture unit for pictures. `textures.ts` uses 0, and grids use 0 to 2. */
export const PICTURE_UNIT = 3;

interface Pooled {
  target: PictureTarget;
  held: boolean;
  used: boolean;
}

export function createTargetPool(gl: WebGL2RenderingContext): TargetPool {
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  let pool: Pooled[] = [];

  const create = (x: number, y: number, width: number, height: number): PictureTarget | null => {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + PICTURE_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    // Incomplete when there was no memory for the texture.
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      return { framebuffer, texture, x, y, width, height };
    }
    gl.deleteFramebuffer(framebuffer);
    gl.deleteTexture(texture);
    return null;
  };
  const drop = ({ target }: Pooled): void => {
    gl.deleteFramebuffer(target.framebuffer);
    gl.deleteTexture(target.texture);
  };

  return {
    acquire(x, y, width, height) {
      if (width < 1 || height < 1 || width > maxSize || height > maxSize) return null;
      let entry = pool.find(({ held, target }) => !held && target.width === width && target.height === height);
      if (entry) {
        entry.target.x = x;
        entry.target.y = y;
      } else {
        const target = create(x, y, width, height);
        if (!target) return null;
        entry = { target, held: true, used: true };
        pool.push(entry);
      }
      entry.held = true;
      entry.used = true;
      return entry.target;
    },
    release(target) {
      const entry = pool.find((other) => other.target === target);
      if (entry) entry.held = false;
    },
    endFrame() {
      pool.filter(({ used }) => !used).forEach(drop);
      pool = pool.filter(({ used }) => used);
      for (const entry of pool) entry.used = false;
    },
    destroy() {
      pool.forEach(drop);
      pool = [];
    },
  };
}
