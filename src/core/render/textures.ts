import { CELL_WORDS, type TextBuffer } from '../buffer/buffer';
import { LOOKUP_SIZE, type GlyphAtlas } from '../glyphs/atlas';
import { dirtyRanges } from './dirtyRanges';

/** The GPU copies of the glyph atlas and of every buffer on screen. */
export interface GridTextures {
  /** Upload what changed in the atlas since the last call. */
  syncAtlas(atlas: GlyphAtlas): void;
  /** Upload what changed in a buffer. Null when it is empty or too big to draw. */
  syncCells(buffer: TextBuffer): WebGLTexture | null;
  /** Free the textures of buffers that are not in `live`. */
  prune(live: ReadonlySet<TextBuffer>): void;
  readonly sheet: WebGLTexture | null;
  readonly lookup: WebGLTexture | null;
  destroy(): void;
}

interface CellTexture {
  texture: WebGLTexture;
  cols: number;
  rows: number;
  /** The buffer version it holds. */
  seen: number;
}

export function createGridTextures(gl: WebGL2RenderingContext): GridTextures {
  const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const grids = new Map<TextBuffer, CellTexture>();
  const reported = new WeakSet<TextBuffer>();
  let sheet: WebGLTexture | null = null;
  let lookup: WebGLTexture | null = null;
  let atlasSeen = 0;

  const bind = (texture: WebGLTexture): void => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  };

  /** A new texture, left bound. */
  const create = (format: number, width: number, height: number): WebGLTexture => {
    const texture = gl.createTexture();
    bind(texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
  };

  const drop = (buffer: TextBuffer): void => {
    const held = grids.get(buffer);
    if (!held) return;
    gl.deleteTexture(held.texture);
    grids.delete(buffer);
  };

  return {
    get sheet() {
      return sheet;
    },
    get lookup() {
      return lookup;
    },

    syncAtlas(atlas) {
      if (atlas.version === atlasSeen) return;
      const changes = atlas.changesSince(atlasSeen);
      if (changes.resized || !sheet) {
        gl.deleteTexture(sheet);
        sheet = create(gl.RGBA8, atlas.sheetWidth, atlas.sheetHeight);
      }
      if (changes.sheet) {
        const { y, height } = changes.sheet;
        const width = atlas.sheetWidth;
        bind(sheet);
        gl.texSubImage2D(
          gl.TEXTURE_2D, 0, 0, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, atlas.pixels, y * width * 4,
        );
      }
      lookup ??= create(gl.R16UI, LOOKUP_SIZE, LOOKUP_SIZE);
      if (changes.lookup) {
        const { y, height } = changes.lookup;
        bind(lookup);
        gl.texSubImage2D(
          gl.TEXTURE_2D, 0, 0, y, LOOKUP_SIZE, height, gl.RED_INTEGER, gl.UNSIGNED_SHORT, atlas.lookup, y * LOOKUP_SIZE,
        );
      }
      atlasSeen = atlas.version;
    },

    syncCells(buffer) {
      const { cols, rows } = buffer;
      if (cols === 0 || rows === 0) return null;
      if (cols > maxSize || rows > maxSize) {
        if (!reported.has(buffer)) {
          console.error(`atomic-tui: a ${cols}x${rows} buffer is too big to draw; the limit here is ${maxSize} cells.`);
          reported.add(buffer);
        }
        return null;
      }

      let held = grids.get(buffer);
      if (held && (held.cols !== cols || held.rows !== rows)) {
        drop(buffer);
        held = undefined;
      }
      if (!held) {
        // Versions start at 1, so a new texture takes every row.
        held = { texture: create(gl.RGBA32UI, cols, rows), cols, rows, seen: 0 };
        grids.set(buffer, held);
      }
      if (held.seen !== buffer.version) {
        bind(held.texture);
        for (const { y, height } of dirtyRanges(buffer.rowVersions, held.seen)) {
          gl.texSubImage2D(
            gl.TEXTURE_2D, 0, 0, y, cols, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, buffer.cells, y * cols * CELL_WORDS,
          );
        }
        held.seen = buffer.version;
      }
      return held.texture;
    },

    prune(live) {
      for (const buffer of [...grids.keys()]) {
        if (!live.has(buffer)) drop(buffer);
      }
    },

    destroy() {
      for (const buffer of [...grids.keys()]) drop(buffer);
      gl.deleteTexture(sheet);
      gl.deleteTexture(lookup);
      sheet = null;
      lookup = null;
      atlasSeen = 0;
    },
  };
}
