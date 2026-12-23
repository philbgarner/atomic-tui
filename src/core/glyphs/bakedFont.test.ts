import { describe, expect, it } from 'vitest';
import { decodeBakedFont } from './bakedFont';

const base64 = (bytes: number[]): string => btoa(String.fromCharCode(...bytes));
const bits = Array.from({ length: 36 }, (_, i) => i);
const source = { name: 'two', credit: 'me', codePoints: base64([0x41, 0, 0, 0x25]), bits: base64(bits) };

describe('decodeBakedFont', () => {
  it('decodes two glyphs', () => {
    const font = decodeBakedFont(source);
    expect(font).toMatchObject({ name: 'two', credit: 'me' });
    expect([...font.codePoints]).toEqual([0x41, 0x2500]);
    expect([...font.bits]).toEqual(bits);
  });

  it('rejects broken data', () => {
    expect(() => decodeBakedFont({ ...source, codePoints: base64([0x41, 0, 0]) })).toThrow('odd number');
    expect(() => decodeBakedFont({ ...source, bits: base64([1]) })).toThrow('bytes of bits');
    expect(() => decodeBakedFont({ ...source, codePoints: base64([0x42, 0, 0x42, 0]) })).toThrow('ascending');
  });
});
