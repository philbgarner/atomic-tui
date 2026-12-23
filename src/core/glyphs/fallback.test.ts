import { describe, expect, it } from 'vitest';
import { ibmVga9x16 } from '../font/ibmVga9x16';
import { LOOKALIKES, fallbackId, isBlankId } from './fallback';

const font = new Set<number>(ibmVga9x16.codePoints);
const has = (id: number): boolean => font.has(id);
const shown = (char: string): string => String.fromCharCode(fallbackId(char.charCodeAt(0), has));

describe('LOOKALIKES', () => {
  it('maps characters the font lacks to ones it has, once each', () => {
    const sources = LOOKALIKES.flatMap(([, chars]) => [...chars]);
    for (const [target] of LOOKALIKES) expect(font.has(target.charCodeAt(0))).toBe(true);
    expect(sources.filter((char) => font.has(char.charCodeAt(0)))).toEqual([]);
    expect(new Set(sources).size).toBe(sources.length);
  });
});

describe('fallbackId', () => {
  it('uses lookalikes, then base letters, then the missing-character glyph', () => {
    expect(['╭', '▇', '★', '☐', '❤', 'ǎ', '漢'].map(shown)).toEqual(['┌', '█', '*', '□', '♥', 'a', '\ufffd']);
    expect(['≰', '∉', '≢', '≮'].map(shown)).toEqual(Array(4).fill('\ufffd'));
    expect(fallbackId(0x6f22, (id) => id === 0x3f)).toBe(0x3f);
    expect(fallbackId(0x6f22, () => false)).toBe(0);
  });
});

describe('isBlankId', () => {
  it('covers controls, zero widths, combining marks and selectors', () => {
    for (const id of [0, 0x1f, 0x7f, 0x9f, 0x0302, 0x200b, 0x200e, 0x2060, 0xfe0f, 0xfeff]) expect(isBlankId(id)).toBe(true);
    for (const id of [0x20, 0xa0, 0xad, 0x2010, 0xfffd]) expect(isBlankId(id)).toBe(false);
  });
});
