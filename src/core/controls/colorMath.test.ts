import { expect, it } from 'vitest';
import { contrastOn, hexToHsv, hsvToHex, parseHex } from './colorMath';

it('parseHex takes the usual forms', () => {
  expect(parseHex('#FFb000')).toBe('#ffb000');
  expect(parseHex(' fb0 ')).toBe('#ffbb00');
  for (const bad of ['', '#', '#ff', '#ffff', '#gggggg', '#1234567', 'red']) expect(parseHex(bad)).toBeNull();
});

it('goes to HSV and back', () => {
  expect(hexToHsv('#ff0000')).toEqual({ h: 0, s: 1, v: 1 });
  expect(hexToHsv('#00ff00')).toEqual({ h: 120, s: 1, v: 1 });
  expect(hexToHsv('#0000ff')).toEqual({ h: 240, s: 1, v: 1 });
  expect(hexToHsv('#808080')).toMatchObject({ h: 0, s: 0 });
  expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 });
  expect(hsvToHex({ h: 360, s: 1, v: 1 })).toBe('#ff0000');
  for (let n = 0; n < 0x1000000; n += 7919) {
    const hex = `#${n.toString(16).padStart(6, '0')}`;
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  }
});

it('contrastOn picks what can be seen', () => {
  expect([contrastOn('#ffff00'), contrastOn('#0000ff')]).toEqual(['#000000', '#ffffff']);
});
