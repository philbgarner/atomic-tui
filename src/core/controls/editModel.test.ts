import { describe, expect, it } from 'vitest';
import {
  cellCount, cellToOffset, cleanText, limitInsert, offsetToCell, rowEnd, rowOf, scrollToShow, textRows, wordAt,
} from './editModel';

const DECOMPOSED = 'e\u0301';

it('cleanText settles line breaks and accents', () => {
  expect(cleanText('a\r\nb\rc\nd', true)).toBe('a\nb\nc\nd');
  expect(cleanText('a\r\nb\rc\nd', false)).toBe('abcd');
  expect(cleanText(DECOMPOSED, false)).toBe('é');
});

describe('offsets', () => {
  it('count an emoji as one cell and two units', () => {
    expect([0, 1, 2, 3, 4].map((at) => offsetToCell('a😀b', at))).toEqual([0, 1, 1, 2, 3]);
    expect([0, 1, 2, 3].map((at) => cellToOffset('a😀b', at))).toEqual([0, 1, 3, 4]);
  });
  it('are right in text that is not in NFC yet', () => {
    expect(offsetToCell(`x${DECOMPOSED}y`, 3)).toBe(2);
    expect(offsetToCell(`x${DECOMPOSED}y`, 4)).toBe(3);
  });
  it('stop at the ends', () => {
    expect([offsetToCell('ab', -1), offsetToCell('ab', 9)]).toEqual([0, 2]);
    expect([cellToOffset('ab', -1), cellToOffset('ab', 9)]).toEqual([0, 2]);
  });
});

describe('textRows', () => {
  const pieces = (value: string, width: number) => textRows(value, width).map(({ start, end }) => value.slice(start, end));
  it('gives each row its place', () => {
    expect(textRows('', 5)).toEqual([{ start: 0, end: 0 }]);
    expect(textRows('ab\n', 5)).toEqual([{ start: 0, end: 2 }, { start: 3, end: 3 }]);
    expect(textRows('one two', 4)).toEqual([{ start: 0, end: 3 }, { start: 4, end: 7 }]);
    expect(textRows('abcdef', 4)).toEqual([{ start: 0, end: 4 }, { start: 4, end: 6 }]);
    expect(textRows('a   bcd', 3)).toEqual([{ start: 0, end: 1 }, { start: 4, end: 7 }]);
    expect(textRows('a\tbcd', 3)).toEqual([{ start: 0, end: 1 }, { start: 2, end: 5 }]);
    expect(pieces('     a', 3)).toEqual(['   ', '  a']);
    expect(textRows('abc   ', 3)).toEqual([{ start: 0, end: 3 }]);
    expect(textRows('ab', 0)).toHaveLength(2);
  });
  it('has a row for every place, in order', () => {
    // Every text of up to 7 of these characters.
    const check = (text: string): void => {
      for (const width of [1, 2, 3, 4]) {
        const rows = textRows(text, width);
        let last = 0;
        for (let cell = 0; cell <= cellCount(text); cell++) {
          const row = rowOf(rows, cell);
          expect(row === last || row === last + 1).toBe(true);
          last = row;
        }
        expect(last).toBe(rows.length - 1);
        rows.forEach(({ start, end }, i) => {
          expect(end - start).toBeLessThanOrEqual(width);
          expect(rowOf(rows, rowEnd(rows, i))).toBe(i);
          // What is on no row is only spaces and breaks.
          expect(text.slice(end, rows[i + 1]?.start ?? text.length).trim()).toBe('');
        });
      }
      if (text.length < 7) for (const char of ['a', ' ', '\n']) check(text + char);
    };
    check('');
  });
});

it('scrollToShow moves no more than it must', () => {
  expect(scrollToShow(3, 1, 4, 20)).toBe(1);
  expect(scrollToShow(3, 7, 4, 20)).toBe(4);
  expect(scrollToShow(3, 5, 4, 20)).toBe(3);
  expect(scrollToShow(9, 4, 4, 5)).toBe(1);
  expect(scrollToShow(2, 0, 9, 5)).toBe(0);
});

it('wordAt finds words, also from their end', () => {
  expect(wordAt('go nach Köln_1!', 9)).toEqual({ start: 8, end: 14 });
  expect(wordAt('ab cd', 5)).toEqual({ start: 3, end: 5 });
  expect(wordAt('ab cd', 2)).toEqual({ start: 2, end: 3 });
  expect(wordAt('ab!', 3)).toEqual({ start: 3, end: 3 });
  expect(wordAt('', 0)).toEqual({ start: 0, end: 0 });
});

it('limitInsert cuts what was put in', () => {
  expect(limitInsert('ab', 'abc', 3, undefined)).toEqual({ value: 'abc', caret: 3 });
  expect(limitInsert('ab', 'abc', 3, 3)).toEqual({ value: 'abc', caret: 3 });
  // Pasted into the middle of a full field, and of one with some room.
  expect(limitInsert('abcd', 'abXYcd', 4, 4)).toEqual({ value: 'abcd', caret: 2 });
  expect(limitInsert('abc', 'aXYbc', 3, 4)).toEqual({ value: 'aXbc', caret: 2 });
  // Too long from the start: it may shrink.
  expect(limitInsert('abcdef', 'abcde', 5, 3)).toEqual({ value: 'abcde', caret: 5 });
  // More than the caret can explain.
  expect(limitInsert('', 'abcdef', 1, 3)).toEqual({ value: 'bcd', caret: 0 });
});

it('limitInsert takes nothing from a text that was too long already', () => {
  expect(limitInsert('abcdef', 'abcdefX', 7, 3)).toEqual({ value: 'abcdef', caret: 6 });
  expect(limitInsert('abcdef', 'aXYef', 3, 3)).toEqual({ value: 'aXYef', caret: 3 });
});
