import { describe, expect, it } from 'vitest';
import { column, row, stack } from '../controls/containers';
import type { CellRect } from '../effects/attachments';
import type { ControlDef } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { nearest, readingOrder } from './focusOrder';

const item: ControlDef<{ id: string }> = { name: 'item', measure: () => ({ cols: 2, rows: 1 }), focusable: () => true };
const make = (id: string, props: object = {}) => createNode(item, { id, ...props });
const group = (def: ControlDef, children: UiNode[], props: object = {}) => {
  const node = createNode(def, props);
  node.setChildren(children);
  return node;
};
const order = (...children: UiNode[]) => {
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { children });
  return readingOrder(t.ui, t.ui.root).map((node) => (node.props as { id?: string }).id).join('');
};

describe('readingOrder', () => {
  it('goes down one column, then the other', () => {
    expect(order(group(row, [group(column, [make('a'), make('b')]), group(column, [make('c'), make('d')])]))).toBe('abcd');
  });

  it('sorts what is placed by itself by where it is', () => {
    expect(order(make('z', { at: 'bottom-right' }), make('b', { at: 'top-right' }), make('a', { at: 'top-left' }), make('m', { y: 2 }))).toBe('abmz');
  });

  it('keeps the flow together, at its first shown child', () => {
    const flow = group(column, [make('x', { hidden: true }), make('b'), make('a', { x: 5, y: 0 }), make('c')]);
    // The flow starts at the same row, further left.
    expect(order(flow)).toBe('bca');
  });

  it('leaves out what cannot be focused', () => {
    expect(order(group(column, [make('a', { disabled: true }), make('b')]), group(column, [make('c')], { hidden: true }))).toBe('b');
  });
});

const at = (x: number, y: number, cols = 2, rows = 1): CellRect => ({ x, y, cols, rows });

describe('nearest', () => {
  it('moves through a grid and stops at the edge', () => {
    const grid = [0, 1, 2].flatMap((y) => [0, 1, 2].map((x) => at(x * 3, y)));
    const go = (from: number, direction: Parameters<typeof nearest>[2]) => nearest(grid[from], grid, direction);
    expect([go(4, 'up'), go(4, 'down'), go(4, 'left'), go(4, 'right')]).toEqual([1, 7, 3, 5]);
    expect([go(0, 'up'), go(0, 'left'), go(8, 'down'), go(8, 'right')]).toEqual([-1, -1, -1, -1]);
  });

  it('takes one straight ahead before a closer one to the side', () => {
    expect(nearest(at(0, 0), [at(3, 1), at(0, 9)], 'down')).toBe(1);
  });

  it('takes the nearest to the side when none is ahead', () => {
    // 0 + 2 * 9 against 32 + 2 * 9, then 16 + 0 is not ahead of anything.
    expect(nearest(at(0, 0), [at(3, 3), at(3, 1)], 'down')).toBe(1);
    // Going aside costs double: 9 rows down beat 10 columns aside.
    expect(nearest(at(0, 0), [at(15, 1), at(3, 5)], 'down')).toBe(1);
  });

  it('breaks ties by the middle, then by the index', () => {
    expect(nearest(at(2, 0), [at(1, 1), at(2, 1)], 'down')).toBe(1);
    expect(nearest(at(2, 0), [at(1, 1), at(3, 1)], 'down')).toBe(0);
    expect(nearest(at(2, 0), [], 'down')).toBe(-1);
  });
});
