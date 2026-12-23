import { describe, expect, it, vi } from 'vitest';
import { createBuffer } from '../buffer/buffer';
import { LAYER_ORDER } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { row, stack } from './containers';
import { dialogControl } from './dialog';
import { findDrop, itemGhost, paintItem } from './itemDrag';
import { itemGrid, type Item, type ItemGridProps, type ItemGridView } from './itemGrid';

const ITEM: Item = { id: 'a', icon: 'A' };
const GRID = { columns: 2, rows: 1, slotCols: 2, slotRows: 1, items: [ITEM] };

/** Grid `one` has its slots at 0-1 and 3-4, grid `two` at 6-7 and 9-10. */
function setup(two: Partial<ItemGridProps> & { disabled?: boolean } = {}, front: readonly UiNode[] = []) {
  const a = createNode(itemGrid, { ...GRID, name: 'one' });
  const b = createNode(itemGrid, { ...GRID, name: 'two', ...two });
  const both = createNode(row, { gap: 1 });
  both.setChildren([a, b]);
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 30, rows: 8, children: [both, ...front] });
  const find = (col: number, line = 0) => {
    const found = findDrop(a.view as ItemGridView, col, line, 0, ITEM);
    return found && [found.node === a ? 'one' : 'two', found.index];
  };
  return { ...t, find };
}

describe('findDrop', () => {
  it('finds a slot in either grid, but not the source slot, a gap or empty space', () => {
    const { find } = setup();
    expect([find(3), find(6), find(10)]).toEqual([['one', 1], ['two', 0], ['two', 1]]);
    expect([find(0), find(2), find(8), find(20), find(6, 5), find(-1), find(99)]).toEqual(Array(7).fill(null));
  });

  it('not in a disabled grid or slot, or when `canDrop` says no', () => {
    expect(setup({ disabled: true }).find(6)).toBeNull();
    const slot = setup({ disabledSlots: [1], items: [{ ...ITEM, disabled: true }] });
    expect([slot.find(6), slot.find(9)]).toEqual([null, null]);
    const canDrop = vi.fn((_: unknown, index: number) => index === 1);
    const { find } = setup({ canDrop });
    expect([find(6), find(9)]).toEqual([null, ['two', 1]]);
    expect(canDrop.mock.calls[0]).toEqual([{ grid: 'one', index: 0 }, 0, ITEM]);
  });

  it('not through something in front, unless the pointer goes through that', () => {
    const ghost = createNode(itemGhost, { icon: 'x', color: '#fff', countColor: '#fff', slotCols: 2, slotRows: 1, col: 10, row: 0 });
    expect(setup({}, [ghost]).find(9)).toEqual(['two', 1]);
    const wall = createNode(itemGhost, { icon: 'xx', color: '#fff', countColor: '#fff', slotCols: 2, slotRows: 1, col: 10, row: 0, passThrough: false });
    expect(setup({}, [wall]).find(9)).toBeNull();
  });

  it('not outside an open modal', () => {
    const { find, input } = setup({}, [createNode(dialogControl, { open: true, dim: false, message: 'Hello', x: 15, y: 2 })]);
    expect([input.modal?.def.name, find(6)]).toEqual(['dialog', null]);
  });
});

describe('paintItem', () => {
  const draw = (icon: string, count?: number) => {
    const buffer = createBuffer(4, 2);
    paintItem(buffer, 4, 2, icon, count, { fg: 1 }, { fg: 2 });
    return buffer.toText().split('\n').map((line) => line.trimEnd());
  };
  it('centres the icon and puts the count in the corner', () => {
    expect([draw('X'), draw('X', 1), draw('X', 0), draw('AB\nCD', 12)]).toEqual([[' X', ''], [' X', ''], [' X', '   0'], [' AB', ' C12']]);
    expect([draw('X', 12345), draw('ABCDEF')]).toEqual([[' X', '   +'], ['BCDE', '']]);
  });
});

it('the ghost is under the pointer and stays on the screen', () => {
  const ghost = createNode(itemGhost, { icon: 'G', color: '#f00', countColor: '#fff', count: 3, slotCols: 4, slotRows: 2, col: 10, row: 5 });
  const t = testControl(stack, {}, { cols: 30, rows: 8, children: [ghost] });
  expect([ghost.rect, ghost.layer!.order]).toEqual([{ x: 8, y: 4, cols: 4, rows: 2 }, LAYER_ORDER.tooltip]);
  expect([ghost.layer!.buffer.toText().split('\n').map((line) => line.trimEnd()), t.input.over(9, 4)]).toEqual([[' G', '   3'], 'outside']);
  ghost.update({ ...ghost.props, col: 40, row: -3 });
  t.frame();
  expect([ghost.rect.x, ghost.rect.y]).toEqual([26, 0]);
});
