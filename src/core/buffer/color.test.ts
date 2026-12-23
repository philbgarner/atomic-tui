import { describe, expect, it } from 'vitest';
import { TRANSPARENT, parseColor, rgb, rgba, toColor, unpackColor, withAlpha } from './color';

describe('parseColor', () => {
  it('reads the four hex forms and transparent', () => {
    expect(parseColor('#fc0')).toBe(0xffcc00ff);
    expect(parseColor('#fc08')).toBe(0xffcc0088);
    expect(parseColor('#ffcc00')).toBe(0xffcc00ff);
    expect(parseColor('#ffcc0080')).toBe(0xffcc0080);
    expect(parseColor('#FFCC00')).toBe(0xffcc00ff);
    expect(parseColor('Transparent')).toBe(TRANSPARENT);
  });

  it('throws on anything else', () => {
    for (const bad of ['red', '#12345', '#gggggg', '', 'rgb(1,2,3)']) {
      expect(() => parseColor(bad)).toThrow(`Invalid colour: "${bad}"`);
    }
  });
});

describe('packing', () => {
  it('packs, clamps and never goes negative', () => {
    expect(rgba(255, 204, 0, 0.5)).toBe(0xffcc0080);
    expect(rgb(255, 0, 0)).toBe(0xff0000ff);
    expect(rgba(300, -5, 127.6, 2)).toBe(0xff0080ff);
    expect(toColor(-1)).toBe(0xffffffff);
    expect(toColor('#fff')).toBe(0xffffffff);
  });

  it('changes and reads back alpha', () => {
    expect(withAlpha('#ffcc00', 0.5)).toBe(0xffcc0080);
    expect(withAlpha(0xff000080, 1)).toBe(0xff0000ff);
    expect(unpackColor(rgba(1, 2, 3, 0.2))).toEqual({ r: 1, g: 2, b: 3, a: 51 / 255 });
  });

  it('still parses after the cache has been emptied', () => {
    const strings = Array.from({ length: 1500 }, (_, i) => `#${i.toString(16).padStart(6, '0')}`);
    const check = (text: string, i: number) => expect(toColor(text)).toBe(((i << 8) | 0xff) >>> 0);
    strings.forEach(check);
    strings.forEach(check);
  });
});
