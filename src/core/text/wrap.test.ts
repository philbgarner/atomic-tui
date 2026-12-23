import { describe, expect, it } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { plainText, type RichText } from './rich';
import { lineCols, measureRich, paintLine, truncateLine, wrapText, type WrapOptions } from './wrap';

const wrapped = (text: RichText, cols: number, options?: WrapOptions) => wrapText(text, cols, options).map(plainText);

describe('wrapText', () => {
  it('breaks between words', () => {
    expect(wrapped('the quick brown fox', 10)).toEqual(['the quick', 'brown fox']);
    expect(wrapped('abc def', 3)).toEqual(['abc', 'def']);
    expect(wrapped('abc   def', 4)).toEqual(['abc', 'def']);
  });

  it('cuts a long word', () => {
    expect(wrapped('abcdefgh ij', 3)).toEqual(['abc', 'def', 'gh', 'ij']);
    expect(wrapped('a bcdefg', 3)).toEqual(['a', 'bcd', 'efg']);
  });

  it('keeps leading spaces, and trailing ones that fit, without an extra line', () => {
    expect(wrapped('  ab cd', 5)).toEqual(['  ab', 'cd']);
    expect(wrapped('  abcdef', 5)).toEqual(['  abc', 'def']);
    expect(wrapped('abc    ', 4)).toEqual(['abc']);
    expect(wrapped('ab  ', 4)).toEqual(['ab  ']);
    expect(wrapped('      ', 4)).toEqual(['    ', '  ']);
  });

  it('knows every line break, empty lines and tabs', () => {
    expect(wrapped('a\r\nb\rc\n\nd\te', 9)).toEqual(['a', 'b', 'c', '', 'd e']);
    expect(wrapped('', 9)).toEqual(['']);
    expect(wrapped('a\n', 9)).toEqual(['a', '']);
    expect(wrapped(['a', { text: '\nb', fg: 1 }], 9)).toEqual(['a', 'b']);
  });

  it('takes no width, any width, and no wrapping', () => {
    for (const cols of [0, -1, 0.5, NaN]) expect(wrapText('abc', cols)).toEqual([]);
    expect(wrapped('abc def', 3.9)).toEqual(['abc', 'def']);
    expect(wrapped('one two three\nfour', Infinity)).toEqual(['one two three', 'four']);
    expect(wrapped('one two\nthree', 2, { wrap: false })).toEqual(['one two', 'three']);
  });

  it('keeps colours across a break and joins equal neighbours', () => {
    expect(wrapText(['ab ', { text: 'cd ef', fg: 1 }, { text: 'g', fg: 1, bg: 2 }], 5)).toEqual([
      [{ text: 'ab ' }, { text: 'cd', fg: 1 }],
      [{ text: 'ef', fg: 1 }, { text: 'g', fg: 1, bg: 2 }],
    ]);
    expect(wrapText(['a', 'b'], 5)).toEqual([[{ text: 'ab' }]]);
  });

  it('counts a letter with an accent as one cell', () => {
    expect(wrapped('e\u0301e\u0301e\u0301', 2)).toEqual(['éé', 'é']);
    expect(lineCols([{ text: 'e\u0301' }])).toBe(1);
  });

  it('ends in … at maxRows', () => {
    expect(wrapped('ab cd ef', 5, { maxRows: 1 })).toEqual(['ab c…']);
    expect(wrapped('ab cdefg', 5, { maxRows: 1 })).toEqual(['ab…']);
    expect(wrapped('ab\ncd', 5, { maxRows: 2 })).toEqual(['ab', 'cd']);
    expect(wrapped('ab\n\ncd', 5, { maxRows: 2 })).toEqual(['ab', '…']);
    expect(wrapped('ab\ncd', 5, { maxRows: 0 })).toEqual([]);
    expect(wrapText([{ text: 'ab cdefg', fg: 3 }], 5, { maxRows: 1 })).toEqual([[{ text: 'ab', fg: 3 }, { text: '…', fg: 3 }]]);
  });

  it('wraps the same at the width it measured', () => {
    const text = 'You find a rusty sword, two torches and a surprisingly heavy bag of coins.';
    for (let cols = 1; cols < 40; cols++) {
      const size = measureRich(text, cols);
      expect(size.cols).toBeLessThanOrEqual(cols);
      expect(measureRich(text, size.cols)).toEqual(size);
    }
  });
});

it('measures', () => {
  expect(measureRich('abc\nde')).toEqual({ cols: 3, rows: 2 });
  expect(measureRich('abc de', 4)).toEqual({ cols: 3, rows: 2 });
  expect(measureRich('abc de', 4, false)).toEqual({ cols: 6, rows: 1 });
  expect(measureRich('')).toEqual({ cols: 0, rows: 1 });
});

it('truncates', () => {
  const line = [{ text: 'ab', fg: 1 }, { text: 'cd', fg: 2 }];
  expect(truncateLine(line, 4)).toBe(line);
  expect(truncateLine(line, 3)).toEqual([{ text: 'ab…', fg: 1 }]);
  expect(truncateLine(line, 1)).toEqual([{ text: '…', fg: 1 }]);
  expect(truncateLine(line, 0)).toEqual([]);
});

it('paints a line and keeps the background', () => {
  const buffer = createBuffer(8, 1);
  buffer.fill(0, 0, 8, 1, ' ', { bg: '#000080' });
  expect(paintLine(buffer, 1, 0, ['ab', { text: 'e\u0301', fg: '#ff0000' }, { text: 'd', bg: '#00ff00' }], { fg: '#ffffff' })).toBe(4);
  expect(buffer.toText()).toBe(' abéd   ');
  expect(buffer.get(1, 0)).toMatchObject({ fg: 0xffffffff, bg: 0x000080ff });
  expect(buffer.get(3, 0)).toMatchObject({ fg: 0xff0000ff, bg: 0x000080ff });
  expect(buffer.get(4, 0)).toMatchObject({ fg: 0xffffffff, bg: 0x00ff00ff });
});
