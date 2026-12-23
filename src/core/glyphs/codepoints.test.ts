import { describe, expect, it } from 'vitest';
import { measureText, toGlyphId, toGlyphIds } from './codepoints';

describe('toGlyphIds', () => {
  it('maps ASCII and box characters to their code points', () => {
    expect(toGlyphIds('A z┌─╬')).toEqual([0x41, 0x20, 0x7a, 0x250c, 0x2500, 0x256c]);
    expect(toGlyphIds('')).toEqual([]);
  });

  it('composes to one id', () => {
    expect(toGlyphIds('e\u0301')).toEqual([0xe9]);
  });

  it('substitutes what one cell cannot hold', () => {
    expect(toGlyphIds('😀')).toEqual([0xfffd]);
    expect(toGlyphIds('\ud800')).toEqual([0xfffd]);
    expect(toGlyphIds('\t\n\0\u0085')).toEqual([0x20, 0x20, 0x20, 0x20]);
    expect(toGlyphIds('\ue000')).toEqual([0xe000]);
  });
});

describe('toGlyphId', () => {
  it('takes the first character of a string', () => {
    expect(toGlyphId('')).toBe(0);
    expect(toGlyphId('AB')).toBe(0x41);
    expect(toGlyphId('é')).toBe(0xe9);
    expect(toGlyphId('\n')).toBe(0x20);
  });

  it('keeps valid numbers and replaces the rest', () => {
    expect(toGlyphId(0)).toBe(0);
    expect(toGlyphId(9)).toBe(9);
    expect(toGlyphId(0xffff)).toBe(0xffff);
    for (const bad of [-1, 1.5, 0x10000, 0xd800, NaN]) expect(toGlyphId(bad)).toBe(0xfffd);
  });
});

describe('measureText', () => {
  it('counts cells and lines', () => {
    expect(measureText('')).toEqual({ cols: 0, rows: 1 });
    expect(measureText('ab\ncde')).toEqual({ cols: 3, rows: 2 });
    expect(measureText('a\r\nb')).toEqual({ cols: 1, rows: 2 });
    expect(measureText('a😀b')).toEqual({ cols: 3, rows: 1 });
  });
});
