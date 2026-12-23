import { ibmVga9x16 } from '../font/ibmVga9x16';
import { BYTES_PER_GLYPH, type BakedFont } from './bakedFont';
import { CUSTOM_GLYPH_FIRST, CUSTOM_GLYPH_LAST, REPLACEMENT_GLYPH, toGlyphIds } from './codepoints';
import { fallbackId, isBlankId } from './fallback';
import {
  CELL_HEIGHT,
  CELL_WIDTH,
  rowsToImage,
  splitCells,
  toWhite,
  type GlyphRows,
  type ImageLike,
} from './shapes';

export interface CustomGlyph {
  readonly name: string;
  readonly char: string;
  readonly id: number;
}
export interface GlyphArt {
  readonly name: string;
  readonly cols: number;
  readonly rows: number;
  /** One string per row, each `cols` characters long. */
  readonly lines: readonly string[];
}
export interface GlyphOptions {
  /** Draw this real character with the glyph, instead of a new private one. */
  char?: string;
}
export interface ArtOptions {
  /** Tint by the foreground colour. Always true for text rows; default false for images. */
  tint?: boolean;
}
export interface RowRange {
  readonly y: number;
  readonly height: number;
}
export interface AtlasChanges {
  readonly resized: boolean;
  readonly sheet: RowRange | null;
  readonly lookup: RowRange | null;
}

export interface GlyphAtlas {
  readonly font: BakedFont;
  registerGlyph(name: string, shape: GlyphRows | ImageLike, options?: GlyphOptions): CustomGlyph;
  registerTile(name: string, image: ImageLike, options?: GlyphOptions): CustomGlyph;
  registerArt(name: string, art: GlyphRows | ImageLike, options?: ArtOptions): GlyphArt;
  glyph(name: string): CustomGlyph | undefined;
  art(name: string): GlyphArt | undefined;
  coverage(char: string): 'exact' | 'fallback' | 'missing';
  /** Always 576. */
  readonly sheetWidth: number;
  /** 512, 1024 or 2048. */
  readonly sheetHeight: number;
  /** RGBA8, straight alpha, sheetWidth * sheetHeight * 4. Growing replaces the array. */
  readonly pixels: Uint8Array;
  /** 65536 entries, uploaded as 256x256 R16UI. */
  readonly lookup: Uint16Array;
  readonly version: number;
  changesSince(version: number): AtlasChanges;
  subscribe(listener: () => void): () => void;
}

export const SLOTS_PER_ROW = 64;
export const LOOKUP_SIZE = 256;
export const SLOT_MASK = 0x1fff;
export const COLOUR_BIT = 0x8000;

const SHEET_WIDTH = SLOTS_PER_ROW * CELL_WIDTH;
const SHEET_HEIGHTS = [512, 1024, 2048];
const MAX_HEIGHT = 2048;
const MAX_SLOTS = (MAX_HEIGHT / CELL_HEIGHT) * SLOTS_PER_ROW;

const slotsIn = (height: number): number => (height / CELL_HEIGHT) * SLOTS_PER_ROW;

type Registered =
  | { kind: 'glyph'; result: CustomGlyph; charId: number | undefined }
  | { kind: 'art'; result: GlyphArt; ids: readonly number[] };

/** The smallest single range covering every row changed after `version`. */
function changedRows(rowVersions: Uint32Array, version: number, rowHeight: number): RowRange | null {
  let first = -1;
  let last = -1;
  rowVersions.forEach((changed, row) => {
    if (changed <= version) return;
    if (first < 0) first = row;
    last = row;
  });
  return first < 0 ? null : { y: first * rowHeight, height: (last - first + 1) * rowHeight };
}

/** The pixels of one font glyph, as white with alpha 255 or 0. */
function unpackGlyph(font: BakedFont, index: number): Uint8Array {
  const cell = new Uint8Array(CELL_WIDTH * CELL_HEIGHT * 4);
  for (let bit = 0; bit < CELL_WIDTH * CELL_HEIGHT; bit++) {
    const lit = font.bits[index * BYTES_PER_GLYPH + (bit >> 3)] & (0x80 >> (bit & 7));
    cell.set([255, 255, 255, lit ? 255 : 0], bit * 4);
  }
  return cell;
}

export function createGlyphAtlas(options: { font?: BakedFont } = {}): GlyphAtlas {
  const font = options.font ?? ibmVga9x16;
  for (const code of font.codePoints) {
    if (isBlankId(code) || (code >= CUSTOM_GLYPH_FIRST && code <= CUSTOM_GLYPH_LAST)) {
      throw new Error(`Font "${font.name}" has a glyph at the reserved code point ${code}.`);
    }
  }
  const startHeight = SHEET_HEIGHTS.find((height) => slotsIn(height) >= font.codePoints.length + 1);
  if (startHeight === undefined) throw new Error(`Font "${font.name}" has too many glyphs for the atlas.`);

  let sheetHeight = startHeight;
  let pixels = new Uint8Array(SHEET_WIDTH * sheetHeight * 4);
  const lookup = new Uint16Array(LOOKUP_SIZE * LOOKUP_SIZE);
  /** Id to lookup entry, for real (not fallback) glyphs. */
  const own = new Map<number, number>();
  const names = new Map<string, Registered>();
  /** Real characters taken with the `char` option, to the name that took each. */
  const claimed = new Map<number, string>();
  const listeners = new Set<() => void>();
  let nextSlot = 1;
  let nextPrivate = CUSTOM_GLYPH_FIRST;

  // Version 0 while building; every change is stamped with the version it will belong to.
  let version = 0;
  let changed = false;
  let resizedAt = 1;
  const slotRowVersions = new Uint32Array(MAX_HEIGHT / CELL_HEIGHT).fill(1);
  const lookupRowVersions = new Uint32Array(LOOKUP_SIZE).fill(1);

  const setEntry = (id: number, entry: number): void => {
    if (lookup[id] === entry) return;
    lookup[id] = entry;
    lookupRowVersions[id >> 8] = version + 1;
    changed = true;
  };

  const drawCell = (slot: number, cell: Uint8Array): void => {
    const x = (slot % SLOTS_PER_ROW) * CELL_WIDTH;
    const y = Math.floor(slot / SLOTS_PER_ROW) * CELL_HEIGHT;
    let differs = false;
    for (let row = 0; row < CELL_HEIGHT; row++) {
      const at = ((y + row) * SHEET_WIDTH + x) * 4;
      for (let i = 0; i < CELL_WIDTH * 4; i++) {
        const value = cell[row * CELL_WIDTH * 4 + i];
        if (pixels[at + i] === value) continue;
        pixels[at + i] = value;
        differs = true;
      }
    }
    if (!differs) return;
    slotRowVersions[Math.floor(slot / SLOTS_PER_ROW)] = version + 1;
    changed = true;
  };

  const resolveAll = (): void => {
    const has = (id: number): boolean => own.has(id);
    for (let id = 1; id < lookup.length; id++) {
      let entry = own.get(id);
      if (entry === undefined) entry = isBlankId(id) ? 0 : (own.get(fallbackId(id, has)) ?? 0);
      setEntry(id, entry);
    }
  };

  /** Draw over a slot that is already in use, moving its colour bit if it changed. */
  const redraw = (id: number, cell: Uint8Array, colour: boolean): void => {
    const old = own.get(id)!;
    const slot = old & SLOT_MASK;
    const entry = slot | (colour ? COLOUR_BIT : 0);
    drawCell(slot, cell);
    if (entry === old) return;
    own.set(id, entry);
    // Characters that fall back to this one point at the same slot.
    for (let other = 1; other < lookup.length; other++) {
      if (lookup[other] !== 0 && (lookup[other] & SLOT_MASK) === slot) setEntry(other, entry);
    }
  };

  const checkSlots = (count: number): void => {
    if (nextSlot + count > MAX_SLOTS) throw new Error('the glyph atlas is full');
  };

  const checkPrivate = (count: number): void => {
    if (nextPrivate + count - 1 > CUSTOM_GLYPH_LAST) throw new Error('no private characters left');
  };

  /** Take the next free slot for `id`, growing the sheet if needed. Call `checkSlots` first. */
  const addGlyph = (id: number, cell: Uint8Array, colour: boolean): void => {
    const slot = nextSlot++;
    if (slot >= slotsIn(sheetHeight)) {
      sheetHeight *= 2;
      const grown = new Uint8Array(SHEET_WIDTH * sheetHeight * 4);
      grown.set(pixels);
      pixels = grown;
      resizedAt = version + 1;
      changed = true;
    }
    own.set(id, slot | (colour ? COLOUR_BIT : 0));
    drawCell(slot, cell);
  };

  /** Make one call's changes visible: one version step and one notification. */
  const commit = (): void => {
    if (!changed) return;
    changed = false;
    version += 1;
    for (const listener of [...listeners]) listener();
  };

  const checkName = (name: string): void => {
    if (typeof name !== 'string' || name === '') throw new Error('A glyph needs a name.');
  };

  /** The id of a `char` option, or a throw if it cannot be claimed. */
  const toCharId = (char: string): number => {
    const ids = typeof char === 'string' ? toGlyphIds(char) : [];
    if (ids.length !== 1 || String.fromCharCode(ids[0]) !== char.normalize('NFC')) {
      throw new Error(`char must be one character below U+10000 that is not a control code, not "${char}".`);
    }
    const id = ids[0];
    if (/\s/.test(char) || isBlankId(id) || (id >= CUSTOM_GLYPH_FIRST && id <= CUSTOM_GLYPH_LAST)) {
      throw new Error(`char cannot be a space, an invisible character or a private one (U+${id.toString(16)}).`);
    }
    return id;
  };

  const registerCell = (name: string, cell: Uint8Array, colour: boolean, char: string | undefined): CustomGlyph => {
    const known = names.get(name);
    if (known) {
      if (known.kind !== 'glyph') throw new Error(`"${name}" is art and cannot be replaced by a glyph.`);
      const same = char === undefined || (known.charId !== undefined && toCharId(char) === known.charId);
      if (!same) throw new Error(`"${name}" was registered with a different char.`);
      redraw(known.result.id, cell, colour);
      commit();
      return known.result;
    }

    const charId = char === undefined ? undefined : toCharId(char);
    if (charId !== undefined) {
      const holder = claimed.get(charId);
      if (holder !== undefined) throw new Error(`"${char}" already belongs to "${holder}".`);
    } else {
      checkPrivate(1);
    }
    const inFont = charId !== undefined && own.has(charId);
    if (!inFont) checkSlots(1);

    const id = charId ?? nextPrivate++;
    if (inFont) {
      redraw(id, cell, colour);
    } else {
      addGlyph(id, cell, colour);
      // A new real character can change what others fall back to; a private one cannot.
      if (charId === undefined) setEntry(id, own.get(id)!);
      else resolveAll();
    }
    if (charId !== undefined) claimed.set(charId, name);
    const result: CustomGlyph = { name, id, char: String.fromCharCode(id) };
    names.set(name, { kind: 'glyph', result, charId });
    commit();
    return result;
  };

  const oneCell = (method: string, name: string, image: ImageLike): Uint8Array => {
    const { cells } = splitCells(image);
    if (image.width !== CELL_WIDTH || image.height !== CELL_HEIGHT) {
      throw new Error(
        `${method}: "${name}" is ${image.width}x${image.height}, but a glyph must be 9x16; use registerArt for bigger art.`,
      );
    }
    return cells[0];
  };

  const isRows = (shape: GlyphRows | ImageLike): shape is GlyphRows => Array.isArray(shape);

  // Build the font into slots 1, 2, ...
  font.codePoints.forEach((code, index) => addGlyph(code, unpackGlyph(font, index), false));
  resolveAll();
  commit();

  return {
    font,
    sheetWidth: SHEET_WIDTH,
    get sheetHeight() {
      return sheetHeight;
    },
    get pixels() {
      return pixels;
    },
    lookup,
    get version() {
      return version;
    },

    registerGlyph(name, shape, glyphOptions) {
      checkName(name);
      const image = isRows(shape) ? rowsToImage(shape) : toWhite(shape);
      return registerCell(name, oneCell('registerGlyph', name, image), false, glyphOptions?.char);
    },

    registerTile(name, image, glyphOptions) {
      checkName(name);
      return registerCell(name, oneCell('registerTile', name, image), true, glyphOptions?.char);
    },

    registerArt(name, art, artOptions) {
      checkName(name);
      const tint = isRows(art) || (artOptions?.tint ?? false);
      const source = isRows(art) ? rowsToImage(art) : art;
      const { cols, rows, cells } = splitCells(tint ? toWhite(source) : source);
      const known = names.get(name);
      if (known) {
        if (known.kind !== 'art') throw new Error(`"${name}" is a glyph and cannot be replaced by art.`);
        const { result, ids } = known;
        if (result.cols !== cols || result.rows !== rows) {
          throw new Error(`"${name}" is ${result.cols}x${result.rows} cells and cannot become ${cols}x${rows}.`);
        }
        cells.forEach((cell, i) => redraw(ids[i], cell, !tint));
        commit();
        return result;
      }

      checkPrivate(cells.length);
      checkSlots(cells.length);
      const ids = cells.map((cell) => {
        const id = nextPrivate++;
        addGlyph(id, cell, !tint);
        setEntry(id, own.get(id)!);
        return id;
      });
      const lines = Array.from({ length: rows }, (_, row) =>
        String.fromCharCode(...ids.slice(row * cols, (row + 1) * cols)),
      );
      const result: GlyphArt = { name, cols, rows, lines };
      names.set(name, { kind: 'art', result, ids });
      commit();
      return result;
    },

    glyph(name) {
      const known = names.get(name);
      return known?.kind === 'glyph' ? known.result : undefined;
    },

    art(name) {
      const known = names.get(name);
      return known?.kind === 'art' ? known.result : undefined;
    },

    coverage(char) {
      const ids = toGlyphIds(char);
      if (ids.length !== 1) throw new Error(`coverage takes one character, not "${char}".`);
      const id = ids[0];
      // An emoji has already become U+FFFD here, so it shows the missing-character glyph.
      if (id === REPLACEMENT_GLYPH && char !== '\ufffd') return 'missing';
      if (own.has(id) || isBlankId(id)) return 'exact';
      const shown = fallbackId(id, (other) => own.has(other));
      return shown === 0 || shown === REPLACEMENT_GLYPH || shown === 0x3f ? 'missing' : 'fallback';
    },

    changesSince(since) {
      const resized = since < resizedAt;
      return {
        resized,
        sheet: resized ? { y: 0, height: sheetHeight } : changedRows(slotRowVersions, since, CELL_HEIGHT),
        lookup: changedRows(lookupRowVersions, since, 1),
      };
    },

    subscribe(listener) {
      const entry = (): void => listener();
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
  };
}
