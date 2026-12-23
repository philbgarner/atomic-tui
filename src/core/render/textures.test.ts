import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { createGlyphAtlas } from '../glyphs/atlas';
import { createGridTextures } from './textures';

interface Upload {
  texture: unknown;
  y: number;
  width: number;
  height: number;
  data: ArrayLike<number>;
  offset: number;
}

const CONSTANTS = [
  'MAX_TEXTURE_SIZE', 'TEXTURE0', 'TEXTURE_2D', 'RGBA', 'RGBA8', 'UNSIGNED_BYTE', 'R16UI', 'RED_INTEGER',
  'UNSIGNED_SHORT', 'RGBA32UI', 'RGBA_INTEGER', 'UNSIGNED_INT', 'NEAREST', 'CLAMP_TO_EDGE', 'TEXTURE_MIN_FILTER',
  'TEXTURE_MAG_FILTER', 'TEXTURE_WRAP_S', 'TEXTURE_WRAP_T',
];

function setup() {
  let bound: unknown = null;
  let count = 0;
  const uploads: Upload[] = [];
  const stored: { texture: unknown; format: string; width: number; height: number }[] = [];
  const deleted: unknown[] = [];
  const fake = {
    ...Object.fromEntries(CONSTANTS.map((name) => [name, name])),
    getParameter: () => 100,
    createTexture: () => ({ texture: ++count }),
    activeTexture: () => {},
    bindTexture: (_target: string, texture: unknown) => {
      bound = texture;
    },
    texParameteri: () => {},
    texStorage2D: (_target: string, _levels: number, format: string, width: number, height: number) => {
      stored.push({ texture: bound, format, width, height });
    },
    texSubImage2D: (...args: unknown[]) => {
      const [, , , y, width, height, , , data, offset] = args as [
        string, number, number, number, number, number, string, string, ArrayLike<number>, number,
      ];
      uploads.push({ texture: bound, y, width, height, data, offset });
    },
    deleteTexture: (texture: unknown) => {
      if (texture) deleted.push(texture);
    },
  };
  const textures = createGridTextures(fake as unknown as WebGL2RenderingContext);
  /** The uploads since the last call. */
  const takeUploads = () => uploads.splice(0);
  return { textures, stored, deleted, takeUploads };
}

const DOT = ['#........', ...Array.from({ length: 15 }, () => '.........')];

afterEach(() => vi.restoreAllMocks());

describe('cells', () => {
  it('uploads everything first, then nothing, then only the changed rows', () => {
    const { textures, stored, takeUploads } = setup();
    const buffer = createBuffer(5, 8);
    const texture = textures.syncCells(buffer);
    expect(stored).toEqual([{ texture, format: 'RGBA32UI', width: 5, height: 8 }]);
    expect(takeUploads()).toEqual([{ texture, y: 0, width: 5, height: 8, data: buffer.cells, offset: 0 }]);

    expect(textures.syncCells(buffer)).toBe(texture);
    expect(takeUploads()).toEqual([]);

    buffer.put(2, 6, 'x');
    expect(textures.syncCells(buffer)).toBe(texture);
    expect(takeUploads()).toEqual([
      { texture, y: 6, width: 5, height: 1, data: buffer.cells, offset: 6 * 5 * 4 },
    ]);
    expect(stored).toHaveLength(1);
  });

  it('makes a new texture after a resize and reads the new cells', () => {
    const { textures, deleted, takeUploads } = setup();
    const buffer = createBuffer(5, 8);
    const old = textures.syncCells(buffer);
    const oldCells = buffer.cells;
    takeUploads();
    buffer.resize(6, 3);
    const texture = textures.syncCells(buffer);
    expect(texture).not.toBe(old);
    expect(deleted).toEqual([old]);
    const [upload] = takeUploads();
    expect(upload).toMatchObject({ y: 0, width: 6, height: 3, offset: 0 });
    expect(upload.data).toBe(buffer.cells);
    expect(upload.data).not.toBe(oldCells);
  });

  it('reads the new cells after a resize there and back', () => {
    const { textures, takeUploads } = setup();
    const buffer = createBuffer(5, 8);
    textures.syncCells(buffer);
    takeUploads();
    buffer.resize(9, 9);
    buffer.resize(5, 8);
    textures.syncCells(buffer);
    const [upload] = takeUploads();
    expect(upload).toMatchObject({ y: 0, height: 8 });
    expect(upload.data).toBe(buffer.cells);
  });

  it('gives null for an empty or oversized buffer, reporting the second once', () => {
    const { textures, stored } = setup();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(textures.syncCells(createBuffer(0, 4))).toBeNull();
    expect(error).not.toHaveBeenCalled();
    const big = createBuffer(101, 1);
    expect(textures.syncCells(big)).toBeNull();
    expect(textures.syncCells(big)).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(stored).toEqual([]);
  });

  it('prunes only the buffers that are gone', () => {
    const { textures, deleted, takeUploads } = setup();
    const kept = createBuffer(2, 2);
    const gone = createBuffer(2, 2);
    const keptTexture = textures.syncCells(kept);
    const goneTexture = textures.syncCells(gone);
    takeUploads();
    textures.prune(new Set([kept]));
    expect(deleted).toEqual([goneTexture]);
    expect(textures.syncCells(kept)).toBe(keptTexture);
    expect(takeUploads()).toEqual([]);
  });
});

describe('atlas', () => {
  it('uploads everything first, then only what changed', () => {
    const { textures, stored, takeUploads } = setup();
    const atlas = createGlyphAtlas();
    const glyph = atlas.registerGlyph('dot', DOT);
    textures.syncAtlas(atlas);
    expect(stored).toEqual([
      { texture: textures.sheet, format: 'RGBA8', width: 576, height: 512 },
      { texture: textures.lookup, format: 'R16UI', width: 256, height: 256 },
    ]);
    expect(takeUploads()).toEqual([
      { texture: textures.sheet, y: 0, width: 576, height: 512, data: atlas.pixels, offset: 0 },
      { texture: textures.lookup, y: 0, width: 256, height: 256, data: atlas.lookup, offset: 0 },
    ]);

    textures.syncAtlas(atlas);
    expect(takeUploads()).toEqual([]);

    // A new picture for a known glyph: one row of slots, and no lookup rows.
    atlas.registerGlyph('dot', [...DOT.slice(1), DOT[0]]);
    textures.syncAtlas(atlas);
    const y = Math.floor((atlas.lookup[glyph.id] & 0x1fff) / 64) * 16;
    expect(takeUploads()).toEqual([
      { texture: textures.sheet, y, width: 576, height: 16, data: atlas.pixels, offset: y * 576 * 4 },
    ]);
  });

  it('makes a new sheet when the atlas grows', () => {
    const { textures, deleted, takeUploads } = setup();
    const atlas = createGlyphAtlas();
    textures.syncAtlas(atlas);
    const { sheet: old, lookup } = textures;
    takeUploads();
    atlas.registerArt('big', { width: 9 * 40, height: 16 * 40, data: new Uint8Array(9 * 40 * 16 * 40 * 4) });
    expect(atlas.sheetHeight).toBeGreaterThan(512);
    textures.syncAtlas(atlas);
    expect(deleted).toEqual([old]);
    expect(textures.lookup).toBe(lookup);
    const [sheetUpload] = takeUploads();
    expect(sheetUpload).toMatchObject({ texture: textures.sheet, y: 0, height: atlas.sheetHeight });
    expect(sheetUpload.data).toBe(atlas.pixels);
  });

  it('destroys everything', () => {
    const { textures, deleted } = setup();
    textures.syncAtlas(createGlyphAtlas());
    textures.syncCells(createBuffer(2, 2));
    textures.destroy();
    expect(deleted).toHaveLength(3);
    expect(textures.sheet).toBeNull();
    expect(textures.lookup).toBeNull();
  });
});
