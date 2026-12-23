import { describe, expect, it } from 'vitest';
import { createNode } from './node';
import { anchorRect, placePopup, type PopupOptions } from './popup';
import { testControl } from './testControl';

const SCREEN = { cols: 40, rows: 20 };
const ANCHOR = { x: 10, y: 8, cols: 6, rows: 1 };
const place = (options: PopupOptions = {}, anchor = ANCHOR, size = { cols: 4, rows: 5 }, screen = SCREEN) => {
  const { x, y, cols, rows, side } = placePopup(anchor, size, screen, options);
  return [x, y, cols, rows, side];
};

describe('placePopup', () => {
  it('goes to each side, with each alignment', () => {
    expect(place()).toEqual([10, 9, 4, 5, 'below']);
    expect(place({ align: 'center' })).toEqual([11, 9, 4, 5, 'below']);
    expect(place({ align: 'end', gap: 1 })).toEqual([12, 10, 4, 5, 'below']);
    expect(place({ side: 'above', shift: 2 })).toEqual([12, 3, 4, 5, 'above']);
    expect(place({ side: 'right', shift: -1 })).toEqual([16, 7, 4, 5, 'right']);
    expect(place({ side: 'left', align: 'center' })).toEqual([6, 6, 4, 5, 'left']);
    expect(place({ side: 'left', align: 'end', gap: 2 })).toEqual([4, 4, 4, 5, 'left']);
  });

  it('flips to the other side when that has more room', () => {
    expect(place({}, { ...ANCHOR, y: 17 })).toEqual([10, 12, 4, 5, 'above']);
    expect(place({ side: 'above' }, { ...ANCHOR, y: 2 })).toEqual([10, 3, 4, 5, 'below']);
    expect(place({ side: 'right' }, { ...ANCHOR, x: 33 })).toEqual([29, 8, 4, 5, 'left']);
    expect(place({ side: 'left' }, { ...ANCHOR, x: 1 })).toEqual([7, 8, 4, 5, 'right']);
    // Neither fits: it stays where there is more.
    expect(place({}, { ...ANCHOR, y: 8 }, { cols: 4, rows: 15 })).toEqual([10, 9, 4, 11, 'below']);
  });

  it('gets lower to fit, but not below 3 rows when it has them', () => {
    const low = { cols: 40, rows: 4 };
    expect(place({}, { ...ANCHOR, y: 2 }, { cols: 4, rows: 9 }, low)).toEqual([10, 0, 4, 3, 'above']);
    expect(place({}, { ...ANCHOR, y: 2 }, { cols: 4, rows: 2 }, low)).toEqual([10, 0, 4, 2, 'above']);
  });

  it('stays on the screen', () => {
    expect(place({}, { ...ANCHOR, x: 38 })).toEqual([36, 9, 4, 5, 'below']);
    expect(place({ align: 'end' }, { ...ANCHOR, x: -5 })).toEqual([0, 9, 4, 5, 'below']);
    expect(place({ side: 'right' }, { ...ANCHOR, y: 18 })).toEqual([16, 15, 4, 5, 'right']);
    expect(place({}, ANCHOR, { cols: 99, rows: 99 })).toEqual([0, 9, 40, 11, 'below']);
  });
});

it('anchorRect takes a control, a ref, cells and a cell', () => {
  const t = testControl({ name: 'box' }, { width: 3, height: 2, x: 1, y: 1 });
  const rect = { x: 1, y: 1, cols: 3, rows: 2 };
  expect(anchorRect(t.node)).toEqual(rect);
  expect(anchorRect({ current: t.node })).toEqual(rect);
  expect(anchorRect(rect)).toBe(rect);
  expect(anchorRect({ x: 4, y: 5 })).toEqual({ x: 4, y: 5, cols: 0, rows: 0 });
  expect(anchorRect({ current: null })).toBeNull();
  expect(anchorRect(createNode({ name: 'box' }, {}))).toBeNull();
  t.node.update({ hidden: true });
  t.frame();
  expect(anchorRect({ current: t.node })).toBeNull();
});
