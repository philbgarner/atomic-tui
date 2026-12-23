import { describe, expect, it } from 'vitest';
import { checkImage, rowsToImage, splitCells, toWhite } from './shapes';

const image = (width: number, height: number, fill = 7) => ({
  width,
  height,
  data: new Uint8Array(width * height * 4).fill(fill),
});

describe('rowsToImage', () => {
  it('lights the # pixels', () => {
    expect([...rowsToImage(['#. ']).data]).toEqual([255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 0]);
  });

  it('throws on bad rows', () => {
    expect(() => rowsToImage([])).toThrow();
    expect(() => rowsToImage([''])).toThrow();
    expect(() => rowsToImage(['##', '#'])).toThrow('row 2');
    expect(() => rowsToImage(['##', '#x'])).toThrow('row 2');
  });
});

describe('images', () => {
  it('rejects bad ones', () => {
    for (const bad of [image(0, 1), image(1.5, 2), { width: 2, height: 2, data: new Uint8Array(15) }]) {
      expect(() => checkImage(bad)).toThrow();
    }
  });

  it('makes a white copy that keeps alpha', () => {
    const source = image(1, 1);
    expect([...toWhite(source).data]).toEqual([255, 255, 255, 7]);
    expect([...source.data]).toEqual([7, 7, 7, 7]);
  });

  it('splits into cells and pads with transparency', () => {
    const wide = splitCells(image(16, 16));
    expect([wide.cols, wide.rows, wide.cells.length]).toEqual([2, 1, 2]);
    expect(wide.cells[1]).toHaveLength(576);
    const pixel = (x: number) => [...wide.cells[1].subarray(x * 4, x * 4 + 4)];
    expect(pixel(6)).toEqual([7, 7, 7, 7]);
    expect(pixel(7)).toEqual([0, 0, 0, 0]);
    expect(pixel(8)).toEqual([0, 0, 0, 0]);
    expect(splitCells(image(9, 17))).toMatchObject({ cols: 1, rows: 2 });
  });
});
