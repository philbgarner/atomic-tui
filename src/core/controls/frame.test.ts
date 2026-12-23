import { describe, expect, it } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { closeButtonAt, frameHeadingCols, paintFrame, type PaintFrameOptions } from './frame';

const colours = { frame: 'single', border: 1, background: 0x101010ff } as const;
const painted = (cols: number, rows: number, options: Partial<PaintFrameOptions>) => {
  const buffer = createBuffer(cols, rows);
  paintFrame(buffer, cols, rows, { ...colours, ...options });
  return buffer;
};
const top = (cols: number, options: Partial<PaintFrameOptions>) => painted(cols, 2, options).toText().split('\n')[0];

describe('paintFrame', () => {
  it('has the title at the left and the button at the right', () => {
    expect(top(20, { heading: 'Inventory', closeButton: true })).toBe('┌─ Inventory ───[×]┐');
    expect(top(20, { heading: 'Inventory' })).toBe('┌─ Inventory ──────┐');
    expect(top(8, { closeButton: true })).toBe('┌───[×]┐');
    expect(top(8, { heading: '' })).toBe('┌──────┐');
  });

  it('truncates the title', () => {
    expect(top(17, { heading: 'Inventory', closeButton: true })).toBe('┌─ Inventory [×]┐');
    expect(top(16, { heading: 'Inventory', closeButton: true })).toBe('┌─ Invento… [×]┐');
    expect(top(14, { heading: 'Inventory' })).toBe('┌─ Inventory ┐');
    expect(top(13, { heading: 'Inventory' })).toBe('┌─ Invento… ┐');
    expect(top(20, { heading: 'Two\nlines' })).toBe('┌─ Two ────────────┐');
  });

  it('survives any size', () => {
    expect(top(8, { heading: 'Inventory', closeButton: true })).toBe('┌───[×]┐');
    expect(top(5, { heading: 'Inventory', closeButton: true })).toBe('┌[×]┐');
    expect(top(4, { heading: 'Inventory', closeButton: true })).toBe('┌──┐');
    for (const cols of [0, 1, 2]) expect(() => painted(cols, 0, { heading: 'a', closeButton: true })).not.toThrow();
  });

  it('fills the inside, or leaves it alone', () => {
    expect(painted(4, 3, {}).get(1, 1)).toMatchObject({ solid: true, bg: 0x101010ff });
    expect(painted(4, 3, { fill: false }).get(1, 1)).toEqual({ glyph: 0, fg: 0, bg: 0, solid: false });
    expect(painted(4, 3, { fill: undefined }).get(1, 1)?.solid).toBe(true);
  });

  it('leaves what is behind for a see-through background', () => {
    const buffer = createBuffer(20, 3);
    buffer.fill(0, 0, 20, 3, ' ', { bg: 0x202020ff });
    paintFrame(buffer, 20, 3, { ...colours, background: 0, heading: 'T', closeButton: true, closeHot: true, closeHoverBg: 'transparent' });
    for (const [x, y] of [[0, 0], [2, 0], [3, 0], [17, 0], [1, 1]]) expect(buffer.get(x, y)?.bg).toBe(0x202020ff);
  });

  it('uses its colours', () => {
    const options = { heading: ['a', { text: 'b', fg: 9 }], title: 2, closeButton: true, close: 3, closeHover: 4, closeHoverBg: 0x0505ff };
    const buffer = painted(20, 2, options);
    expect([0, 3, 4, 17].map((x) => buffer.get(x, 0)?.fg)).toEqual([1, 2, 9, 3]);
    expect(painted(20, 2, { ...options, closeHot: true }).get(17, 0)).toMatchObject({ fg: 4, bg: 0x0505ff });
    expect(painted(20, 2, { closeButton: true, closeHot: true }).get(17, 0)).toMatchObject({ fg: 1, bg: 0x101010ff });
  });
});

it('knows the width the title needs', () => {
  expect([frameHeadingCols('Inventory', true), frameHeadingCols('Inventory', false)]).toEqual([17, 14]);
  expect([frameHeadingCols(undefined, true), frameHeadingCols('', false)]).toEqual([6, 2]);
});

it('knows the cells of the close button', () => {
  const hits = (cols: number, y: number) => Array.from({ length: cols }, (_, x) => x).filter((x) => closeButtonAt(x, y, cols));
  expect(hits(10, 0)).toEqual([6, 7, 8]);
  expect(hits(10, 1)).toEqual([]);
  expect(hits(5, 0)).toEqual([1, 2, 3]);
  expect(hits(4, 0)).toEqual([]);
});
