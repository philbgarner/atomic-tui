import { describe, expect, it } from 'vitest';
import { toGlyphId } from '../glyphs/codepoints';
import { ARM_DOWN, ARM_LEFT, ARM_RIGHT, armsOf, borderIds, joinGlyph } from './box';

const LINE_CHARS = [...'─│┌┐└┘├┤┬┴┼═║╒╓╔╕╖╗╘╙╚╛╜╝╞╟╠╡╢╣╤╥╦╧╨╩╪╫╬'];

const join = (existing: string, incoming: string, mask?: number): string =>
  String.fromCharCode(joinGlyph(toGlyphId(existing), toGlyphId(incoming), mask));

describe('line table', () => {
  it('has 40 characters with unique arms', () => {
    expect(LINE_CHARS).toHaveLength(40);
    const arms = LINE_CHARS.map((char) => armsOf(toGlyphId(char)));
    expect(arms).not.toContain(0);
    expect(new Set(arms).size).toBe(40);
    expect(armsOf(0x41)).toBe(0);
  });

  it('gives each named style its characters', () => {
    const chars = (style: Parameters<typeof borderIds>[0]): string => String.fromCharCode(...Object.values(borderIds(style)));
    expect(chars('single')).toBe('┌─┐││└─┘');
    expect(chars('double')).toBe('╔═╗║║╚═╝');
    expect(chars('double-horizontal')).toBe('╒═╕││╘═╛');
    expect(chars('double-vertical')).toBe('╓─╖║║╙─╜');
    expect(chars('solid')).toBe('████████');
  });

  it('takes custom characters and rejects bad styles', () => {
    const custom = {
      topLeft: 'a', top: 'b', topRight: 'c', left: 'd', right: 'e', bottomLeft: 'f', bottom: 'g', bottomRight: 0x68,
    };
    expect(String.fromCharCode(...Object.values(borderIds(custom)))).toBe('abcdefgh');
    expect(() => borderIds('toString' as 'single')).toThrow('Unknown border style');
    expect(() => borderIds({ ...custom, top: undefined as unknown as string })).toThrow('"top"');
  });
});

describe('joinGlyph', () => {
  it('joins the selected arms', () => {
    expect(join('║', '─', ARM_RIGHT)).toBe('╟');
    expect(join('║', '─', ARM_LEFT)).toBe('╢');
    expect(join('║', '─')).toBe('╫');
    expect(join('│', '─')).toBe('┼');
    expect(join('═', '│', ARM_DOWN)).toBe('╤');
    expect(join('║', '┌')).toBe('╟');
  });

  it('always gives a line character for two line characters', () => {
    for (const a of LINE_CHARS) {
      for (const b of LINE_CHARS) {
        const merged = joinGlyph(toGlyphId(a), toGlyphId(b));
        expect(armsOf(merged)).not.toBe(0);
      }
    }
  });

  it('returns the incoming glyph when either is not a line', () => {
    expect(join('A', '─')).toBe('─');
    expect(join('─', 'A')).toBe('A');
  });
});
