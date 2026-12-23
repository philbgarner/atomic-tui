import { expect, it } from 'vitest';
import { gridSize, neighbour, slotAt, slotCount, slotRect } from './slots';

const G = { columns: 3, rows: 2, slotCols: 4, slotRows: 2 };
const WAYS = ['left', 'right', 'up', 'down'] as const;

it('sizes', () => {
  expect([gridSize(G), slotCount(G)]).toEqual([{ cols: 14, rows: 5 }, 6]);
  expect(gridSize({ columns: 1.9, rows: 0, slotCols: 0.5, slotRows: 2 })).toEqual({ cols: 1, rows: 0 });
  expect(() => gridSize({ ...G, columns: NaN })).toThrow("An item grid's columns must be a finite number, not NaN.");
  expect(() => slotAt({ ...G, rows: Infinity }, 0, 0)).toThrow('finite');
});

it('finds slots and gaps', () => {
  expect([slotRect(G, 0), slotRect(G, 5)]).toEqual([{ x: 0, y: 0, cols: 4, rows: 2 }, { x: 10, y: 3, cols: 4, rows: 2 }]);
  expect([slotAt(G, 0, 0), slotAt(G, 3, 1), slotAt(G, 5, 0), slotAt(G, 13, 4)]).toEqual([0, 0, 1, 5]);
  const outside = [[4, 0], [0, 2], [-1, 0], [0, -1], [14, 0], [15, 0], [0, 6]];
  expect(outside.map(([x, y]) => slotAt(G, x, y))).toEqual(Array(7).fill(null));
});

it('goes to neighbours, not round the edges', () => {
  expect(WAYS.map((way) => neighbour(G, 1, way))).toEqual([0, 2, null, 4]);
  expect(WAYS.map((way) => neighbour(G, 5, way))).toEqual([4, null, 2, null]);
  expect(WAYS.map((way) => neighbour({ ...G, columns: 1 }, 0, way))).toEqual([null, null, null, 1]);
});
