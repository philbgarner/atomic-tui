import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_FG, SOLID, createBuffer, ownedPainter, ownerAt, type TextBuffer } from './buffer';

const word = (buffer: TextBuffer, x: number, y: number, n: number): number =>
  buffer.cells[(y * buffer.cols + x) * 4 + n];

describe('cells', () => {
  it('starts empty at version 1', () => {
    const buffer = createBuffer(4.9, 3);
    expect([buffer.cols, buffer.rows]).toEqual([4, 3]);
    expect(buffer.cells).toHaveLength(48);
    expect(buffer.cells.every((value) => value === 0)).toBe(true);
    expect(buffer.version).toBe(1);
    expect([...buffer.rowVersions]).toEqual([1, 1, 1]);
  });

  it('stores glyph, ownership and colours in their words', () => {
    const buffer = createBuffer(3, 2);
    buffer.put(1, 1, 'A', { fg: '#ff0000', bg: '#00ff0080' });
    expect(word(buffer, 1, 1, 0)).toBe(0x10041);
    expect(word(buffer, 1, 1, 0) & SOLID).toBe(SOLID);
    expect(word(buffer, 1, 1, 1)).toBe(0xff0000ff);
    expect(word(buffer, 1, 1, 2)).toBe(0x00ff0080);
    expect(word(buffer, 1, 1, 3)).toBe(0);
    expect(buffer.get(1, 1)).toEqual({ glyph: 0x41, fg: 0xff0000ff, bg: 0x00ff0080, solid: true });
    expect(buffer.isSolid(1.5, 1.5)).toBe(true);
    expect(buffer.isSolid(-1, 0)).toBe(false);
  });

  it('keeps omitted colours, and defaults the foreground of an empty cell', () => {
    const buffer = createBuffer(3, 1);
    buffer.put(0, 0, 'a');
    expect(buffer.get(0, 0)).toMatchObject({ fg: DEFAULT_FG, bg: 0 });
    buffer.put(0, 0, 'b', { fg: '#111', bg: '#222' });
    buffer.put(0, 0, 'c');
    expect(buffer.get(0, 0)).toMatchObject({ glyph: 0x63, fg: 0x111111ff, bg: 0x222222ff });
    buffer.put(1, 0, 'a', { fg: 'transparent' });
    expect(buffer.get(1, 0)!.fg).toBe(0);
    buffer.put(2, 0, null, { bg: '#222' });
    expect(buffer.get(2, 0)).toMatchObject({ glyph: 0, fg: 0 });
  });

  it('recolours with a null glyph, and sets or clears ownership', () => {
    const buffer = createBuffer(2, 1);
    buffer.text(0, 0, 'a ');
    expect(buffer.isSolid(1, 0)).toBe(true);
    buffer.fill(0, 0, 2, 1, null, { bg: '#333' });
    expect(buffer.toText()).toBe('a ');
    expect(buffer.get(0, 0)!.bg).toBe(0x333333ff);
    buffer.put(0, 0, null, { passThrough: true });
    expect(buffer.isSolid(0, 0)).toBe(false);
  });
});

describe('clipping', () => {
  it('clips at every edge without wrapping', () => {
    const buffer = createBuffer(3, 3);
    buffer.text(-1, 0, 'abcde');
    buffer.text(2, 1, 'xy');
    buffer.put(0, -1, 'n');
    buffer.put(0, 3, 'n');
    expect(buffer.toText()).toBe('bcd\n  x\n   ');
    buffer.clear();
    buffer.fill(-5, -5, 1e9, 1e9, '#');
    expect(buffer.toText()).toBe('###\n###\n###');
  });

  it('floors fractions and ignores NaN and empty sizes', () => {
    const buffer = createBuffer(3, 2);
    buffer.put(1.9, 0.9, 'a');
    expect(buffer.toText()).toBe(' a \n   ');
    const version = buffer.version;
    buffer.put(NaN, 0, 'b');
    buffer.text(0, NaN, 'b');
    buffer.fill(0, 0, 0.5, 2, 'b');
    buffer.fill(0, 0, NaN, 2, 'b');
    buffer.hline(0, 0, -3);
    buffer.vline(NaN, 0, 2);
    buffer.box(0, 0, 0, 2);
    buffer.box(NaN, 0, 2, 2);
    buffer.clear(NaN, 0, 2, 2);
    expect(buffer.version).toBe(version);
  });

  it('splits text into lines', () => {
    const buffer = createBuffer(4, 3);
    buffer.text(1, 0, 'ab\r\n\ncd');
    expect(buffer.toText()).toBe(' ab \n    \n cd ');
    expect(buffer.isSolid(0, 1)).toBe(false);
  });
});

describe('boxes', () => {
  it('draws normal, small and thin boxes', () => {
    const buffer = createBuffer(4, 3);
    buffer.box(0, 0, 4, 3);
    expect(buffer.toText()).toBe('┌──┐\n│  │\n└──┘');
    expect(buffer.isSolid(1, 1)).toBe(false);
    buffer.clear();
    buffer.box(0, 0, 2, 2);
    expect(buffer.toText()).toBe('┌┐  \n└┘  \n    ');
    buffer.clear();
    buffer.box(0, 0, 1, 3, { fill: 'x' });
    expect(buffer.toText()).toBe('│   \n│   \n│   ');
    buffer.clear();
    buffer.box(0, 0, 3, 1, { fill: 'x' });
    expect(buffer.toText()).toBe('─── \n    \n    ');
    buffer.clear();
    buffer.box(0, 0, 1, 1);
    expect(buffer.toText()).toBe('─   \n    \n    ');
  });

  it('handles each kind of fill', () => {
    const buffer = createBuffer(3, 3);
    buffer.put(1, 1, 'q');
    buffer.box(0, 0, 3, 3);
    expect(buffer.get(1, 1)!.glyph).toBe(0x71);
    buffer.box(0, 0, 3, 3, { fill: null, bg: '#123' });
    expect(buffer.get(1, 1)).toMatchObject({ glyph: 0x71, bg: 0x112233ff });
    buffer.box(0, 0, 3, 3, { fill: ' ' });
    expect(buffer.get(1, 1)).toMatchObject({ glyph: 0x20, solid: true });
  });

  it('joins dividers into a frame and each other', () => {
    const buffer = createBuffer(5, 5);
    buffer.box(0, 0, 5, 5, { border: 'double' });
    buffer.hline(0, 2, 5, { join: true });
    expect(buffer.toText().split('\n')[2]).toBe('╟───╢');
    buffer.vline(2, 0, 5, { join: true });
    expect(buffer.toText()).toBe('╔═╤═╗\n║ │ ║\n╟─┼─╢\n║ │ ║\n╚═╧═╝');
    buffer.hline(0, 2, 5);
    expect(buffer.toText().split('\n')[2]).toBe('─────');
  });

  it('uses the line ends, not where clipping cut it', () => {
    const buffer = createBuffer(3, 3);
    buffer.vline(2, 0, 3, { border: 'double', join: true });
    buffer.hline(0, 1, 9, { join: true });
    expect(buffer.get(2, 1)!.glyph).toBe('╫'.charCodeAt(0));
    buffer.clear();
    buffer.vline(0, 0, 3);
    buffer.hline(-4, 1, 5, { join: true });
    expect(buffer.get(0, 1)!.glyph).toBe('┤'.charCodeAt(0));
  });
});

describe('regions', () => {
  it('clips and offsets to local coordinates, and nests', () => {
    const buffer = createBuffer(6, 4);
    const region = buffer.region(1, 1, 3, 2);
    expect([region.cols, region.rows]).toEqual([3, 2]);
    region.fill(-1, -1, 10, 10, '.');
    expect(buffer.toText()).toBe('      \n ...  \n ...  \n      ');
    const inner = region.region(2, 1, 5, 5);
    expect([inner.cols, inner.rows]).toEqual([5, 5]);
    inner.text(0, 0, 'abc');
    expect(buffer.toText()).toBe('      \n ...  \n ..a  \n      ');
    expect(region.get(2, 1)!.glyph).toBe(0x61);
    expect(inner.get(0, 0)!.glyph).toBe(0x61);
    expect(region.get(3, 0)).toBeNull();
    expect(region.get(-1, 0)).toBeNull();
  });

  it('scrolls in both directions, and clears its visible area', () => {
    const buffer = createBuffer(4, 3);
    buffer.fill(0, 0, 4, 3, '#');
    const region = buffer.region(1, 0, 2, 2, { x: 1, y: 3 });
    region.text(0, 3, 'abc\ndef\nghi');
    expect(buffer.toText()).toBe('#bc#\n#ef#\n####');
    expect(region.get(1, 3)!.glyph).toBe(0x62);
    expect(region.get(0, 0)).toBeNull();
    region.clear();
    expect(buffer.toText()).toBe('#  #\n#  #\n####');
    buffer.region(0, 0, 2, 2, { x: -1, y: -1 }).put(0, 0, 'z');
    expect(buffer.get(1, 1)!.glyph).toBe(0x7a);
  });

  it('stays safe after the buffer shrinks', () => {
    const buffer = createBuffer(4, 4);
    const region = buffer.region(1, 1, 3, 3);
    buffer.resize(2, 2);
    region.fill(0, 0, 3, 3, 'x');
    expect(buffer.toText()).toBe('  \n x');
    expect(region.get(1, 1)).toBeNull();
  });
});

describe('change tracking', () => {
  it('bumps and notifies once per call, marking only changed rows', () => {
    const buffer = createBuffer(4, 4);
    const listener = vi.fn();
    buffer.subscribe(listener);
    buffer.box(0, 0, 3, 3, { fill: ' ' });
    expect(buffer.version).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect([...buffer.rowVersions]).toEqual([2, 2, 2, 1]);
    buffer.region(0, 3, 4, 1).text(0, 0, 'hi');
    expect(buffer.version).toBe(3);
    expect(listener).toHaveBeenCalledTimes(2);
    expect([...buffer.rowVersions]).toEqual([2, 2, 2, 3]);
  });

  it('does nothing for identical writes', () => {
    const buffer = createBuffer(3, 3);
    buffer.box(0, 0, 3, 3);
    const listener = vi.fn();
    buffer.subscribe(listener);
    buffer.box(0, 0, 3, 3);
    buffer.put(1, 1, null, { passThrough: true });
    buffer.clear(1, 1, 1, 1);
    buffer.resize(3, 3);
    expect(listener).not.toHaveBeenCalled();
    expect(buffer.version).toBe(2);
  });

  it('unsubscribes, safely twice', () => {
    const buffer = createBuffer(1, 1);
    const listener = vi.fn();
    const first = buffer.subscribe(listener);
    buffer.subscribe(listener);
    first();
    first();
    buffer.put(0, 0, 'a');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('leaves the buffer untouched on an invalid colour', () => {
    const buffer = createBuffer(3, 3);
    expect(() => buffer.box(0, 0, 3, 3, { fg: '#fff', bg: 'red', fill: ' ' })).toThrow('Invalid colour');
    expect(buffer.cells.every((value) => value === 0)).toBe(true);
    expect(buffer.version).toBe(1);
  });
});

describe('resize and toText', () => {
  it('keeps the overlapping top left and marks every row', () => {
    const buffer = createBuffer(3, 2);
    buffer.text(0, 0, 'abc\ndef');
    buffer.cells[3] = 7;
    buffer.resize(4, 3);
    expect(buffer.toText()).toBe('abc \ndef \n    ');
    expect(word(buffer, 0, 0, 3)).toBe(7);
    expect([...buffer.rowVersions]).toEqual([3, 3, 3]);
    buffer.resize(2, 1);
    expect(buffer.toText()).toBe('ab');
    buffer.resize(0, 0);
    expect(buffer.toText()).toBe('');
    expect(buffer.version).toBe(5);
    buffer.resize(0, 0);
    expect(buffer.version).toBe(5);
  });

  it('rejects invalid sizes', () => {
    for (const [cols, rows] of [[-1, 1], [1, NaN], [Infinity, 1], [-0.5, 1]]) {
      expect(() => createBuffer(cols, rows)).toThrow(RangeError);
      expect(() => createBuffer(1, 1).resize(cols, rows)).toThrow(RangeError);
    }
  });
});

describe('ownedPainter', () => {
  it('marks what it draws, also through regions, and leaves the rest', () => {
    const buffer = createBuffer(6, 2);
    ownedPainter(buffer, 1, false).region(1, 0, 4, 1).fill(0, 0, 9, 9, 'a');
    ownedPainter(buffer, 2, false).put(2, 0, 'b');
    ownedPainter(buffer, 3, true).region(3, 0, 3, 1).fill(0, 0, 3, 1, 'c', { passThrough: false });
    expect(buffer.toText().split('\n')[0]).toBe(' abccc');
    expect([0, 1, 2, 3, 4, 5, 6].map((x) => ownerAt(buffer, x, 0))).toEqual([0, 1, 2, 1, 1, 0, 0]);
    expect([0, 1, 2, 3, 4, 5].map((x) => buffer.isSolid(x, 0))).toEqual([false, true, true, true, true, false]);
    buffer.clear();
    expect(ownerAt(buffer, 1, 0)).toBe(0);
  });
});
