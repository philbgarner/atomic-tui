import { describe, expect, it } from 'vitest';
import { rgba } from '../buffer/color';
import { TYPE_SPEED, frameAt, lerp, mixColor, revealText, typeDuration } from './values';

describe('lerp', () => {
  it('is not clamped', () => {
    expect(lerp(2, 4, 0.5)).toBe(3);
    expect(lerp(2, 4, 2)).toBe(6);
  });
});

describe('mixColor', () => {
  it('gives the ends exactly', () => {
    expect(mixColor('#123456', '#abcdef', 0)).toBe(0x123456ff);
    expect(mixColor('#123456', '#abcdef', 1)).toBe(0xabcdefff);
    expect(mixColor('#123456', '#abcdef', -1)).toBe(0x123456ff);
  });

  it('mixes black and white', () => {
    expect(mixColor('#000', '#fff', 0.5)).toBe(rgba(127.5, 127.5, 127.5));
  });

  it('does not pass through black when fading from transparent', () => {
    expect(mixColor('transparent', '#ff0000', 0.5)).toBe(rgba(255, 0, 0, 0.5));
    expect(mixColor('transparent', '#00000000', 0.5)).toBe(0);
  });
});

describe('frameAt', () => {
  const list = ['a', 'b', 'c', 'd'];

  it('picks the frame for the progress', () => {
    expect([0, 0.2499, 0.25, 1, -1].map((p) => frameAt(list, p))).toEqual(['a', 'a', 'b', 'd', 'a']);
  });

  it('rejects an empty list', () => {
    expect(() => frameAt([], 0)).toThrow(RangeError);
  });
});

describe('revealText', () => {
  it('counts characters but not line breaks', () => {
    expect(revealText('ab\r\ncd', 3)).toBe('ab\r\nc');
    expect(revealText('ab\ncd', 2)).toBe('ab');
  });

  it('counts a code point as one', () => {
    expect(revealText('e\u0301x', 1)).toBe('\u00e9');
    expect(revealText('😀x', 1)).toBe('😀');
  });

  it('handles the ends', () => {
    expect(revealText('abc', 0)).toBe('');
    expect(revealText('abc', -2)).toBe('');
    expect(revealText('abc', 1.9)).toBe('a');
    expect(revealText('abc', 10)).toBe('abc');
  });
});

describe('typeDuration', () => {
  it('is the time to type the counted characters', () => {
    expect(TYPE_SPEED).toBe(30);
    expect(typeDuration(`${'x'.repeat(30)}\n`)).toBe(1000);
    expect(typeDuration('abcd', 8)).toBe(500);
  });

  it('rejects a bad speed', () => {
    expect(() => typeDuration('a', 0)).toThrow(RangeError);
    expect(() => typeDuration('a', Infinity)).toThrow(RangeError);
  });
});
