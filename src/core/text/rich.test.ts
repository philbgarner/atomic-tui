import { expect, it } from 'vitest';
import { plainText, sameRich, toSpans } from './rich';

it('makes spans of strings and drops empty ones', () => {
  expect(toSpans('a')).toEqual([{ text: 'a' }]);
  expect(toSpans('')).toEqual([]);
  expect(toSpans(['a', '', { text: 'b', fg: 1 }, { text: '', bg: 2 }])).toEqual([{ text: 'a' }, { text: 'b', fg: 1 }]);
});

it('gives the plain text', () => {
  expect(plainText('HP')).toBe('HP');
  expect(plainText(['HP ', { text: 'low', fg: '#f00' }])).toBe('HP low');
});

it('compares', () => {
  const list = ['a', { text: 'b', fg: 1, bg: 2 }];
  expect(sameRich(list, list)).toBe(true);
  expect(sameRich('a', 'a')).toBe(true);
  expect(sameRich('a', 'b')).toBe(false);
  expect(sameRich('a', ['a'])).toBe(false);
  expect(sameRich(['a'], 'a')).toBe(false);
  expect(sameRich(list, ['a', { text: 'b', fg: 1, bg: 2 }])).toBe(true);
  expect(sameRich(list, ['a'])).toBe(false);
  expect(sameRich(['a'], [{ text: 'a' }])).toBe(false);
  for (const other of [{ text: 'c', fg: 1, bg: 2 }, { text: 'b', fg: 3, bg: 2 }, { text: 'b', fg: 1 }]) {
    expect(sameRich(list, ['a', other])).toBe(false);
  }
  expect(sameRich([{ text: 'a', fg: NaN }], [{ text: 'a', fg: NaN }])).toBe(true);
});
