import { describe, expect, it, vi } from 'vitest';
import { ibmVga9x16 } from '../font/ibmVga9x16';
import { COLOUR_BIT, SLOT_MASK, createGlyphAtlas, type GlyphAtlas } from './atlas';
import { rowsToImage } from './shapes';

const rows = (first: string): string[] => [first, ...Array<string>(15).fill('.........')];
const heart = rows('.##.##...');
const other = rows('#########');
const tile = { width: 9, height: 16, data: new Uint8Array(9 * 16 * 4).fill(128) };

const entry = (atlas: GlyphAtlas, char: string): number => atlas.lookup[char.charCodeAt(0)];

/** The alpha of the pixels in the slot that `char` shows. */
function alpha(atlas: GlyphAtlas, char: string): number[] {
  const slot = entry(atlas, char) & SLOT_MASK;
  const values: number[] = [];
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 9; x++) {
      const at = ((Math.floor(slot / 64) * 16 + y) * 576 + (slot % 64) * 9 + x) * 4;
      values.push(atlas.pixels[at + 3]);
    }
  }
  return values;
}

const lit = (art: string[]): number[] => [...art.join('')].map((char) => (char === '#' ? 255 : 0));

describe('a new atlas', () => {
  it('holds the font', () => {
    const atlas = createGlyphAtlas();
    expect([atlas.sheetWidth, atlas.sheetHeight, atlas.version]).toEqual([576, 512, 1]);
    expect(atlas.pixels).toHaveLength(576 * 512 * 4);
    expect(atlas.lookup[0]).toBe(0);
    expect(entry(atlas, ' ')).toBe(1);
    const index = ibmVga9x16.codePoints.indexOf(0x41);
    const expected = Array.from({ length: 144 }, (_, bit) =>
      ibmVga9x16.bits[index * 18 + (bit >> 3)] & (0x80 >> (bit & 7)) ? 255 : 0,
    );
    expect(alpha(atlas, 'A')).toEqual(expected);
    expect(entry(atlas, '╭')).toBe(entry(atlas, '┌'));
    expect(atlas.lookup[0x200b]).toBe(0);
  });

  it('rejects a font that uses reserved code points', () => {
    const font = { name: 'x', credit: '', codePoints: new Uint16Array([0xe000]), bits: new Uint8Array(18) };
    expect(() => createGlyphAtlas({ font })).toThrow('reserved');
  });
});

describe('changesSince', () => {
  it('reports ranges to readers at different versions', () => {
    const atlas = createGlyphAtlas();
    expect(atlas.changesSince(0)).toEqual({
      resized: true,
      sheet: { y: 0, height: 512 },
      lookup: { y: 0, height: 256 },
    });
    expect(atlas.changesSince(1)).toEqual({ resized: false, sheet: null, lookup: null });
    atlas.registerGlyph('a', heart);
    const slotY = Math.floor((ibmVga9x16.codePoints.length + 1) / 64) * 16;
    const first = { resized: false, sheet: { y: slotY, height: 16 }, lookup: { y: 0xe0, height: 1 } };
    expect(atlas.changesSince(1)).toEqual(first);
    atlas.registerGlyph('A', other, { char: 'A' });
    expect(atlas.changesSince(2)).toEqual({ resized: false, sheet: { y: 0, height: 16 }, lookup: null });
    expect(atlas.changesSince(1).sheet).toEqual({ y: 0, height: slotY + 16 });
    expect(atlas.changesSince(1).lookup).toEqual(first.lookup);
    expect(atlas.changesSince(3)).toEqual({ resized: false, sheet: null, lookup: null });
  });
});

describe('registering one cell', () => {
  it('takes private ids and finds them by name', () => {
    const atlas = createGlyphAtlas();
    const glyph = atlas.registerGlyph('heart', heart);
    expect(glyph).toEqual({ name: 'heart', id: 0xe000, char: '\ue000' });
    expect(atlas.glyph('heart')).toBe(glyph);
    expect(atlas.art('heart')).toBeUndefined();
    expect(alpha(atlas, glyph.char)).toEqual(lit(heart));
    expect(entry(atlas, glyph.char) & COLOUR_BIT).toBe(0);
    const coloured = atlas.registerTile('tile', tile);
    expect(coloured.id).toBe(0xe001);
    expect(entry(atlas, coloured.char) & COLOUR_BIT).toBe(COLOUR_BIT);
  });

  it('replaces in place, and ignores identical pictures', () => {
    const atlas = createGlyphAtlas();
    const glyph = atlas.registerGlyph('heart', heart);
    const before = entry(atlas, glyph.char);
    const listener = vi.fn();
    const unsubscribe = atlas.subscribe(listener);
    expect(atlas.registerGlyph('heart', rowsToImage(heart))).toBe(glyph);
    expect(atlas.version).toBe(2);
    expect(listener).not.toHaveBeenCalled();
    expect(atlas.registerGlyph('heart', other)).toBe(glyph);
    expect(atlas.version).toBe(3);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(entry(atlas, glyph.char)).toBe(before);
    expect(alpha(atlas, glyph.char)).toEqual(lit(other));
    unsubscribe();
    unsubscribe();
    atlas.registerGlyph('heart', heart);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('moves the colour bit, also for characters falling back to the slot', () => {
    const atlas = createGlyphAtlas();
    atlas.registerGlyph('corner', heart, { char: '┌' });
    atlas.registerTile('corner', tile);
    for (const char of ['┌', '╭']) expect(entry(atlas, char) & COLOUR_BIT).toBe(COLOUR_BIT);
    expect(entry(atlas, '╭')).toBe(entry(atlas, '┌'));
    atlas.registerGlyph('corner', heart, { char: '┌' });
    expect(entry(atlas, '╭') & COLOUR_BIT).toBe(0);
  });

  it('claims real characters', () => {
    const atlas = createGlyphAtlas();
    expect(atlas.coverage('★')).toBe('fallback');
    const star = atlas.registerGlyph('star', heart, { char: '★' });
    expect(star).toMatchObject({ char: '★', id: 0x2605 });
    expect(atlas.coverage('★')).toBe('exact');
    expect(alpha(atlas, '★')).toEqual(lit(heart));
    atlas.registerGlyph('asterisk', other, { char: '*' });
    expect(alpha(atlas, '☆')).toEqual(lit(other));
    expect(alpha(atlas, '★')).toEqual(lit(heart));
    expect(() => atlas.registerGlyph('second', heart, { char: '★' })).toThrow('already belongs to "star"');
    expect(() => atlas.registerGlyph('star', heart, { char: '☆' })).toThrow('different char');
    expect(atlas.registerGlyph('star', other)).toBe(star);
  });

  it('checks everything before changing anything', () => {
    const atlas = createGlyphAtlas();
    for (const char of ['', 'ab', '😀', '\n', ' ', '\u200b', '\ue000']) {
      expect(() => atlas.registerGlyph('x', heart, { char })).toThrow('char');
    }
    expect(() => atlas.registerGlyph('', heart)).toThrow('name');
    expect(() => atlas.registerGlyph('x', ['##'])).toThrow('2x1');
    expect(() => atlas.registerGlyph('x', ['##'])).toThrow('registerArt');
    expect(() => atlas.registerTile('x', { ...tile, height: 8 })).toThrow();
    expect(atlas.version).toBe(1);
    expect(atlas.glyph('x')).toBeUndefined();
    expect(atlas.registerGlyph('x', heart).id).toBe(0xe000);
  });

  it('says how a character is covered', () => {
    const atlas = createGlyphAtlas();
    expect(atlas.coverage('A')).toBe('exact');
    expect(atlas.coverage('\ufffd')).toBe('exact');
    expect(atlas.coverage('ǎ')).toBe('fallback');
    expect(atlas.coverage('漢')).toBe('missing');
    expect(atlas.coverage('😀')).toBe('missing');
    expect(() => atlas.coverage('ab')).toThrow();
  });
});

describe('art', () => {
  const art = Array.from({ length: 32 }, () => '#'.repeat(20));

  it('takes one id per cell in one version step', () => {
    const atlas = createGlyphAtlas();
    const result = atlas.registerArt('wall', art);
    expect(result).toMatchObject({ cols: 3, rows: 2, lines: ['\ue000\ue001\ue002', '\ue003\ue004\ue005'] });
    expect(atlas.art('wall')).toBe(result);
    expect(atlas.glyph('wall')).toBeUndefined();
    expect(atlas.version).toBe(2);
    expect(entry(atlas, '\ue002') & COLOUR_BIT).toBe(0);
    expect(alpha(atlas, '\ue002')).toEqual(lit(Array<string>(16).fill('##.......')));
    expect(atlas.registerArt('wall', { width: 27, height: 32, data: new Uint8Array(27 * 32 * 4) })).toBe(result);
    expect(entry(atlas, '\ue005') & COLOUR_BIT).toBe(COLOUR_BIT);
    expect(atlas.version).toBe(3);
  });

  it('keeps its size and its kind', () => {
    const atlas = createGlyphAtlas();
    atlas.registerArt('wall', art);
    atlas.registerGlyph('heart', heart);
    expect(() => atlas.registerArt('wall', heart)).toThrow('cannot become');
    expect(() => atlas.registerArt('heart', art)).toThrow('glyph');
    expect(() => atlas.registerGlyph('wall', heart)).toThrow('art');
    expect(atlas.version).toBe(3);
  });
});

describe('limits', () => {
  const block = (cells: number) => ({ width: cells * 9, height: 16, data: new Uint8Array(cells * 9 * 16 * 4).fill(9) });

  it('doubles the sheet past 2048 slots and keeps old pixels', () => {
    const atlas = createGlyphAtlas();
    const before = alpha(atlas, 'A');
    atlas.registerArt('big', block(2048 - 755));
    expect(atlas.sheetHeight).toBe(512);
    const version = atlas.version;
    atlas.registerGlyph('one more', heart);
    expect(atlas.sheetHeight).toBe(1024);
    expect(atlas.pixels).toHaveLength(576 * 1024 * 4);
    expect(alpha(atlas, 'A')).toEqual(before);
    expect(atlas.changesSince(version)).toMatchObject({ resized: true, sheet: { y: 0, height: 1024 } });
  });

  it('runs out of private characters without changing anything', () => {
    const atlas = createGlyphAtlas();
    atlas.registerArt('most', block(6399));
    const { version } = atlas;
    const lookup = atlas.lookup.slice();
    expect(() => atlas.registerArt('two', block(2))).toThrow('no private characters left');
    expect(atlas.version).toBe(version);
    expect(atlas.lookup).toEqual(lookup);
    expect(atlas.registerGlyph('last', heart).id).toBe(0xf8ff);
    expect(() => atlas.registerGlyph('none', heart)).toThrow('no private characters left');
  });

  it('runs out of slots', () => {
    // A big host font, so that the slots run out before the private characters do: 1 + 1791 + 6400 = 8192.
    const codePoints = Uint16Array.from({ length: 1791 }, (_, i) => 0x4e00 + i);
    const font = { name: 'big', credit: '', codePoints, bits: new Uint8Array(codePoints.length * 18) };
    const atlas = createGlyphAtlas({ font });
    atlas.registerArt('most', block(6400));
    expect(atlas.sheetHeight).toBe(2048);
    const { version } = atlas;
    expect(() => atlas.registerGlyph('over', heart, { char: 'A' })).toThrow('atlas is full');
    expect(atlas.version).toBe(version);
  });
});
