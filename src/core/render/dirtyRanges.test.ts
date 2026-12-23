import { expect, it } from 'vitest';
import { dirtyRanges } from './dirtyRanges';

/** Row versions from a picture: `#` is newer than the version seen, 5. */
const rows = (picture: string) => [...picture].map((mark) => (mark === '#' ? 6 : 5));

it('finds none, all, and the first and last row', () => {
  expect(dirtyRanges(rows('....'), 5)).toEqual([]);
  expect(dirtyRanges([], 0)).toEqual([]);
  expect(dirtyRanges(rows('####'), 5)).toEqual([{ y: 0, height: 4 }]);
  expect(dirtyRanges(rows('#....#'), 5)).toEqual([{ y: 0, height: 1 }, { y: 5, height: 1 }]);
});

it('joins rows across a gap of up to two', () => {
  expect(dirtyRanges(rows('.#..##.'), 5)).toEqual([{ y: 1, height: 5 }]);
  expect(dirtyRanges(rows('.#...#.'), 5)).toEqual([{ y: 1, height: 1 }, { y: 5, height: 1 }]);
});

it('takes another gap', () => {
  expect(dirtyRanges(rows('##.#'), 5, 0)).toEqual([{ y: 0, height: 2 }, { y: 3, height: 1 }]);
});
