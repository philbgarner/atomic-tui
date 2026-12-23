import { describe, expect, it } from 'vitest';
import {
  cellToClient,
  clientToCell,
  computeGrid,
  deviceScale,
  gridRect,
  layerRect,
  overlaps,
  padRect,
  sameGrid,
  snappedSize,
} from './geometry';

describe('deviceScale', () => {
  it('rounds to a whole number of device pixels, at least 1', () => {
    expect([1, 1.25, 1.5, 2].map((dpr) => deviceScale(2, dpr))).toEqual([2, 3, 3, 4]);
    expect(deviceScale(0.2, 1)).toBe(1);
  });

  it('rejects a scale that is not above 0', () => {
    for (const scale of [0, -1, NaN, Infinity]) expect(() => deviceScale(scale, 1)).toThrow(RangeError);
  });
});

describe('computeGrid', () => {
  it('fits whole cells and splits the rest evenly', () => {
    expect(computeGrid(1920, 1080, 2)).toEqual({ cols: 106, rows: 33, scale: 2, left: 6, top: 12 });
    expect(computeGrid(1366, 768, 2)).toEqual({ cols: 75, rows: 24, scale: 2, left: 8, top: 0 });
  });

  it('is never smaller than one cell', () => {
    expect(computeGrid(5, 5, 2)).toEqual({ cols: 1, rows: 1, scale: 2, left: 0, top: 0 });
    expect(computeGrid(0, 0, 2)).toEqual({ cols: 1, rows: 1, scale: 2, left: 0, top: 0 });
  });
});

it('sameGrid compares every field', () => {
  const grid = computeGrid(1920, 1080, 2);
  expect(sameGrid(grid, { ...grid })).toBe(true);
  for (const key of ['cols', 'rows', 'scale', 'left', 'top'] as const) {
    expect(sameGrid(grid, { ...grid, [key]: 99 })).toBe(false);
  }
});

it('snappedSize snaps both edges', () => {
  expect(snappedSize(0.5, 10, 1)).toBe(10);
  expect(snappedSize(0, 100.4, 1.25)).toBe(126);
  expect(snappedSize(0, -5, 1)).toBe(0);
});

describe('layerRect', () => {
  const grid = computeGrid(1366, 768, 3); // left 8, top 0
  const box = { x: 0, y: 0, offsetX: 0, offsetY: 0, cols: 4, rows: 2 };

  it('places cells and rounds offsets to device pixels', () => {
    expect(layerRect({ ...box, x: 2, y: 1, offsetX: 0.4, offsetY: -0.5 }, grid)).toEqual({
      x: grid.left + 55, y: grid.top + 47, width: 108, height: 96,
    });
  });

  it('allows negative positions', () => {
    expect(layerRect({ ...box, x: -1, y: -2 }, grid)).toMatchObject({ x: grid.left - 27, y: grid.top - 96 });
  });
});

it('overlaps needs a shared pixel', () => {
  const a = { x: 0, y: 0, width: 10, height: 10 };
  expect(overlaps(a, { x: 10, y: 0, width: 5, height: 5 })).toBe(false);
  expect(overlaps(a, { x: 0, y: -5, width: 5, height: 5 })).toBe(false);
  expect(overlaps(a, { x: 9, y: 9, width: 5, height: 5 })).toBe(true);
  expect(overlaps(a, { x: 5, y: 5, width: 0, height: 5 })).toBe(false);
});

describe('client coordinates', () => {
  // 1366x768 device pixels, 75x24 cells of 18x32, a strip of 8 left and right, shown at (100, 50) with a ratio of 1.
  const wide = computeGrid(1366, 768, 2);
  const canvas = { x: 100, y: 50, width: 1366, height: 768 };
  const at = (x: number, y: number) => clientToCell(x, y, canvas, 1366, 768, wide);

  it('finds the first and last cell', () => {
    expect(at(108, 50)).toEqual({ x: 0, y: 0 });
    expect(at(108 + 75 * 18 - 1, 50 + 767)).toEqual({ x: 74, y: 23 });
  });

  it('gives null in the strips and outside', () => {
    expect(at(107, 60)).toBeNull();
    expect(at(108 + 75 * 18, 60)).toBeNull();
    const tall = computeGrid(180, 100, 2); // 10x3 cells, a strip of 2 above and below
    const box = { x: 0, y: 0, width: 180, height: 100 };
    expect(clientToCell(5, 1, box, 180, 100, tall)).toBeNull();
    expect(clientToCell(5, 2, box, 180, 100, tall)).toEqual({ x: 0, y: 0 });
    expect(clientToCell(5, 98, box, 180, 100, tall)).toBeNull();
  });

  it('works at a ratio of 2', () => {
    const grid = computeGrid(1366, 768, 4);
    const box = { x: 0, y: 0, width: 683, height: 384 };
    expect(clientToCell(grid.left / 2 + 18, 32, box, 1366, 768, grid)).toEqual({ x: 1, y: 1 });
  });

  it('gives null or zeros without a size', () => {
    const hidden = { x: 0, y: 0, width: 0, height: 0 };
    expect(clientToCell(0, 0, hidden, 1366, 768, wide)).toBeNull();
    expect(clientToCell(10, 10, canvas, 0, 0, wide)).toBeNull();
    expect(cellToClient(1, 1, canvas, 0, 0, wide)).toEqual(hidden);
  });

  it('round-trips the centre of a cell at fractional ratios', () => {
    for (const dpr of [1, 1.1, 1.25, 1.5, 2]) {
      const box = { x: 13.5, y: 7.25, width: 801.3, height: 602.7 };
      const width = snappedSize(box.x, box.width, dpr);
      const height = snappedSize(box.y, box.height, dpr);
      const grid = computeGrid(width, height, deviceScale(2, dpr));
      for (const [x, y] of [[0, 0], [3, 5], [grid.cols - 1, grid.rows - 1]]) {
        const rect = cellToClient(x, y, box, width, height, grid);
        const cell = clientToCell(rect.x + rect.width / 2, rect.y + rect.height / 2, box, width, height, grid);
        expect(cell).toEqual({ x, y });
      }
    }
  });
});

it('gridRect covers the grid without the strip', () => {
  expect(gridRect(computeGrid(1366, 768, 2))).toEqual({ x: 8, y: 0, width: 1350, height: 768 });
});

describe('padRect', () => {
  it('grows every side', () => {
    const rect = { x: 3, y: -2, width: 10, height: 20 };
    expect(padRect(rect, 0)).toEqual(rect);
    expect(padRect(rect, 4)).toEqual({ x: -1, y: -6, width: 18, height: 28 });
  });
});
