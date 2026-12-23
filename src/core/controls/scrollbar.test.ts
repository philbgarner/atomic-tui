import { describe, expect, it } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { defaultTheme } from '../theme/theme';
import {
  maxOffset, paintScrollbar, scrollKey, scrollbarDrag, scrollbarGrab, scrollbarStyle, scrollbarTarget, thumbOf,
} from './scrollbar';

const m = (offset: number, total = 100, view = 20) => ({ total, view, offset });
const picture = (rows: number, offset: number, total = 100, view = 20) => {
  const buffer = createBuffer(1, rows);
  paintScrollbar(buffer, 0, 0, rows, m(offset, total, view), scrollbarStyle(defaultTheme));
  return buffer.toText().replaceAll('\n', '');
};

describe('thumbOf', () => {
  it('touches an end only when it is there', () => {
    expect(thumbOf(100, 20, 0, 10)).toEqual({ start: 0, size: 2 });
    expect(thumbOf(100, 20, 1, 10)).toEqual({ start: 1, size: 2 });
    expect(thumbOf(100, 20, 79, 10)).toEqual({ start: 7, size: 2 });
    expect(thumbOf(100, 20, 80, 10)).toEqual({ start: 8, size: 2 });
    expect(thumbOf(100, 20, 999, 10)).toEqual({ start: 8, size: 2 });
  });

  it('works on tiny tracks and with nothing to scroll', () => {
    expect(thumbOf(100, 20, 5, 0)).toEqual({ start: 0, size: 0 });
    expect(thumbOf(100, 20, 5, 1)).toEqual({ start: 0, size: 1 });
    expect(thumbOf(100, 20, 80, 2)).toEqual({ start: 1, size: 1 });
    expect(thumbOf(10, 20, 0, 6)).toEqual({ start: 0, size: 6 });
  });
});

it('paints', () => {
  expect(picture(7, 0)).toBe('▲█░░░░▼');
  expect(picture(7, 40)).toBe('▲░░█░░▼');
  expect(picture(7, 80)).toBe('▲░░░░█▼');
  expect(picture(2, 80)).toBe('░█');
  expect(picture(1, 80)).toBe('█');
  const buffer = createBuffer(1, 1);
  paintScrollbar(buffer, 0, 0, 0, m(0), scrollbarStyle(defaultTheme));
  expect(buffer.toText()).toBe(' ');
});

it('scrolls to a press', () => {
  // 12 rows: arrows, a track of 10 and a thumb of 2.
  expect(scrollbarTarget(0, 12, m(40))).toBe(39);
  expect(scrollbarTarget(11, 12, m(40))).toBe(41);
  expect(scrollbarTarget(1, 12, m(40))).toBe(21);
  expect(scrollbarTarget(10, 12, m(40))).toBe(59);
  expect(scrollbarTarget(5, 12, m(40))).toBe(40);
  expect(scrollbarTarget(0, 12, m(0))).toBe(0);
  expect(scrollbarTarget(10, 12, m(75))).toBe(80);
});

it('drags the thumb to both ends', () => {
  expect(scrollbarGrab(5, 12, m(40))).toBe(0);
  expect(scrollbarGrab(6, 12, m(40))).toBe(1);
  expect(scrollbarGrab(7, 12, m(40))).toBeNull();
  expect(scrollbarGrab(0, 12, m(0))).toBeNull();
  expect(scrollbarDrag(6, 12, m(40), 1)).toBe(40);
  expect(scrollbarDrag(-50, 12, m(40), 1)).toBe(0);
  expect(scrollbarDrag(50, 12, m(40), 1)).toBe(80);
  expect(scrollbarDrag(1, 1, m(40), 0)).toBe(40);
});

it('keeps the offset until the thumb moves', () => {
  // A thumb of 1 on a track of 8: one row stands for about 13 offsets.
  expect(scrollbarDrag(2, 10, m(1, 100, 10), 0)).toBe(1);
  expect(scrollbarDrag(7, 10, m(89, 100, 10), 0)).toBe(89);
  expect(scrollbarDrag(3, 10, m(1, 100, 10), 0)).toBe(26);
});

it('scrolls with keys', () => {
  const keys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'a'];
  expect(keys.map((key) => scrollKey(key, m(40)))).toEqual([39, 41, 21, 59, 0, 80, null]);
  expect([scrollKey('ArrowUp', m(0)), scrollKey('PageDown', m(80))]).toEqual([0, 80]);
  expect(maxOffset(m(0, 5, 20))).toBe(0);
});
