import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeProps } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { row, stack } from './containers';
import { dropMark } from './itemDrag';
import { itemGrid, type Item, type ItemGridProps, type ItemGridState, type ItemGridStyle } from './itemGrid';
import { scrollBox } from './scroll';
import { windowControl } from './window';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

type Props = NodeProps<ItemGridProps, ItemGridStyle>;
const SWORD: Item = { id: 'sword', icon: '/', tooltip: 'A sword', color: '#ff0000' };
const COINS: Item = { id: 'coins', icon: '$', count: 12, tooltip: 'Money' };
const KEY: Item = { id: 'key', icon: 'k', disabled: true };
const ITEMS = [SWORD, COINS, null, KEY];
const [TILE, HOVER, SELECTED, OFF] = [0x2c2c32ff, 0x44444cff, 0xffb000ff, 0x1a1a1eff];

/** Two grids of 3 x 2 slots, 4 x 2 cells each: `bag` from column 0, `bar` from column 16. */
function setup(first: Partial<Props> = {}, second: Partial<Props> = {}) {
  const calls = { onSelect: vi.fn(), onActivate: vi.fn(), onContext: vi.fn(), onMove: vi.fn() };
  const other = { onMove: vi.fn(), onSelect: vi.fn() };
  const a = createNode(itemGrid, { name: 'bag', columns: 3, rows: 2, items: ITEMS, ...calls, ...first });
  const b = createNode(itemGrid, { name: 'bar', columns: 3, rows: 2, items: [], ...other, ...second });
  const both = createNode(row, { gap: 2 });
  both.setChildren([a, b]);
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 60, rows: 16, children: [both] });
  let time = 0;
  const send = (type: 'move' | 'down' | 'up' | 'cancel', x: number, y: number, more = {}) => {
    t.pointer(type, x, y, { time, ...more });
    t.frame();
  };
  const part = (name: string) => a.children.find(({ def }) => def.name === name) ?? null;
  return {
    ...t, a, b, calls, other, send,
    state: () => a.view.state as ItemGridState,
    ghost: () => part('itemGhost'),
    tip: () => part('tooltipPopup'),
    /** Press on the first slot and move. */
    drag(x: number, y: number, more = {}) {
      time += 1000;
      send('move', 1, 0, more);
      send('down', 1, 0, more);
      send('move', x, y, more);
    },
    press(x: number, y: number, button = 0) {
      send('move', x, y);
      send('down', x, y, { button });
      send('up', x, y, { button });
    },
    later: () => void (time += 1000),
    set(change: Partial<Props>, node: UiNode = a) {
      node.update({ ...node.props, ...change });
      t.frame();
    },
    wait(ms: number) {
      vi.advanceTimersByTime(ms);
      t.frame();
    },
  };
}
const textOf = (node: UiNode | null): string[] | undefined =>
  node?.layer?.buffer.toText().split('\n').map((line) => line.trimEnd());

describe('drawing', () => {
  it('shows shaded slots with gaps, icons and counts', () => {
    const { cell, text } = setup();
    expect([cell(0, 0)!.bg, cell(4, 0)!.solid, cell(5, 1)!.bg, cell(0, 2)!.solid]).toEqual([TILE, false, TILE, false]);
    expect(text().split('\n').slice(0, 2).map((line) => line.trimEnd())).toEqual([' /    $', '       12']);
    expect([cell(1, 0)!.fg, cell(6, 0)!.fg, cell(1, 3)!.fg, cell(1, 3)!.bg]).toEqual([0xff0000ff, 0xc0c0c0ff, 0x505054ff, OFF]);
  });

  it('shows the selected, hovered and disabled slots and the cursor', () => {
    const t = setup({ selected: 1, disabledSlots: [2] });
    expect([t.cell(5, 0)!.bg, t.cell(6, 0)!.fg, t.cell(7, 1)!.fg, t.cell(10, 0)!.bg]).toEqual([SELECTED, 0x0c0c0eff, 0x0c0c0eff, OFF]);
    t.send('move', 0, 0);
    expect(t.cell(0, 0)!.bg).toBe(HOVER);
    t.send('move', 4, 0);
    expect(t.cell(0, 0)!.bg).toBe(TILE);
    t.input.focus(t.a);
    t.frame();
    expect([t.cell(5, 1)!.glyph, t.cell(8, 0)!.glyph, t.cell(5, 0)!.fg]).toEqual([0x258c, 0x2590, 0xffffffff]);
    t.set({ disabled: true });
    expect([t.cell(0, 0)!.bg, t.cell(5, 0)!.bg]).toEqual([OFF, OFF]);
  });

  it('a mark never hides a digit', () => {
    const t = setup({ defaultSelected: 1 });
    t.input.focus(t.a);
    t.frame();
    expect(t.text().split('\n').slice(0, 2).map((line) => line.slice(5, 9))).toEqual(['▌$ ▐', '▌ 12']);
  });

  it('a finger lights nothing', () => {
    const t = setup();
    t.send('down', 0, 0, { kind: 'touch' });
    t.send('move', 1, 0, { kind: 'touch' });
    t.send('up', 1, 0, { kind: 'touch' });
    expect([t.state().hover, t.tip()]).toEqual([null, null]);
  });
});

describe('clicks', () => {
  it('one selects, two activate; not in a gap or a disabled slot', () => {
    const t = setup();
    t.press(5, 0);
    expect([t.calls.onSelect.mock.calls, t.cell(5, 0)!.bg, t.input.focused]).toEqual([[[1]], SELECTED, null]);
    t.press(5, 0);
    expect([t.calls.onSelect.mock.calls.length, t.calls.onActivate.mock.calls]).toEqual([1, [[1, COINS]]]);
    t.later();
    t.press(10, 0);
    t.press(10, 0);
    expect([t.calls.onSelect.mock.lastCall, t.calls.onActivate.mock.calls.length]).toEqual([[2], 1]);
    t.press(4, 0);
    t.press(1, 3);
    expect(t.calls.onSelect).toHaveBeenCalledTimes(2);
  });

  it('the host can hold the selection', () => {
    const t = setup({ selected: null });
    t.press(5, 0);
    expect([t.calls.onSelect.mock.calls, t.cell(5, 0)!.bg]).toEqual([[[1]], HOVER]);
    t.set({ selected: 1 });
    expect(t.cell(5, 0)!.bg).toBe(SELECTED);
  });

  it('the right button gives the slot, its item and where it is', () => {
    const onContext = vi.fn();
    const t = setup({}, { onContext });
    t.press(5, 1, 2);
    expect(t.calls.onContext.mock.calls).toEqual([[{ grid: 'bag', index: 1 }, COINS, { x: 5, y: 0, cols: 4, rows: 2 }]]);
    t.press(17, 4, 2);
    expect(onContext.mock.calls).toEqual([[{ grid: 'bar', index: 3 }, null, { x: 16, y: 3, cols: 4, rows: 2 }]]);
    t.press(1, 3, 2);
    expect(t.calls.onContext).toHaveBeenCalledTimes(1);
  });
});

describe('dragging', () => {
  it('moves to another slot of the same grid', () => {
    const t = setup();
    t.drag(10, 1);
    expect(t.ghost()!.rect).toEqual({ x: 8, y: 0, cols: 4, rows: 2 });
    expect([dropMark(t.a), t.cell(11, 0)!.bg, t.cell(10, 0)!.fg, t.cell(1, 0)!.fg]).toEqual([2, HOVER, SELECTED, 0x505054ff]);
    expect(t.layers.layers.at(-1)).toBe(t.ghost()!.layer);
    t.send('move', 12, 5);
    expect([t.ghost()!.rect, dropMark(t.a)]).toEqual([{ x: 10, y: 4, cols: 4, rows: 2 }, null]);
    t.send('move', 10, 1);
    t.send('up', 10, 1);
    expect(t.calls.onMove.mock.calls).toEqual([[{ grid: 'bag', index: 0 }, { grid: 'bag', index: 2 }]]);
    expect([t.calls.onSelect.mock.calls, t.ghost(), dropMark(t.a), t.state().drag]).toEqual([[], null, null, null]);
  });

  it('moves to another grid, and only the source is told', () => {
    const t = setup();
    t.drag(17, 0);
    expect([dropMark(t.a), dropMark(t.b)]).toEqual([null, 0]);
    // Nothing is laid out between the last two.
    t.pointer('move', 22, 3);
    t.pointer('up', 22, 3);
    t.frame();
    expect(t.calls.onMove.mock.calls).toEqual([[{ grid: 'bag', index: 0 }, { grid: 'bar', index: 4 }]]);
    expect([t.other.onMove.mock.calls, t.other.onSelect.mock.calls, dropMark(t.b)]).toEqual([[], [], null]);
  });

  it.each<[string, number, number, Partial<Props>]>([
    ['a gap', 4, 0, {}],
    ['empty space', 40, 12, {}],
    ['a place off the screen', -5, 99, {}],
    ['a disabled slot', 17, 0, { disabledSlots: [0] }],
    ['a disabled item', 1, 3, {}],
    ['a disabled grid', 17, 0, { disabled: true }],
    ['a slot that refuses it', 17, 0, { canDrop: () => false }],
  ])('does nothing on %s', (_, x, y, second) => {
    const t = setup({}, second);
    t.drag(x, y);
    expect([t.ghost() !== null, dropMark(t.a), dropMark(t.b)]).toEqual([true, null, null]);
    t.send('up', x, y);
    expect([t.calls.onMove.mock.calls, t.calls.onSelect.mock.calls, t.ghost()]).toEqual([[], [], null]);
  });

  it('does not start again after Escape, and leaves later Escapes to others', () => {
    const t = setup();
    t.drag(10, 0);
    expect(t.key('Escape')).toBe('used');
    t.frame();
    expect([t.ghost(), dropMark(t.a), t.key('Escape')]).toEqual([null, null, 'pass']);
    t.send('move', 17, 0);
    t.send('up', 17, 0);
    expect([t.calls.onMove.mock.calls, t.ghost(), dropMark(t.b)]).toEqual([[], null, null]);
    t.input.focus(t.a);
    t.drag(10, 0);
    expect([t.key('Escape'), t.input.focused]).toEqual(['used', t.a]);
  });

  it('ends when it is cancelled', () => {
    const t = setup();
    t.drag(17, 0);
    t.send('cancel', 17, 0);
    expect([t.ghost(), dropMark(t.b), t.key('Escape')]).toEqual([null, null, 'pass']);
    t.send('up', 17, 0);
    expect(t.calls.onMove).not.toHaveBeenCalled();
  });

  it('ends when the item is replaced, but not when it only changes', () => {
    const t = setup();
    t.drag(17, 0);
    t.set({ items: [{ ...SWORD, count: 7 }, COINS] });
    expect(textOf(t.ghost())).toEqual([' /', '   7']);
    t.set({ items: [COINS, SWORD] });
    expect([t.ghost(), dropMark(t.b)]).toEqual([null, null]);
    t.send('up', 17, 0);
    // The same before the next frame.
    t.set({ items: ITEMS });
    t.drag(17, 0);
    t.a.update({ ...t.a.props, items: [] });
    t.pointer('up', 17, 0);
    expect(t.calls.onMove).not.toHaveBeenCalled();
  });

  it('ends when its grid leaves, and forgets a target that leaves', () => {
    const t = setup();
    t.drag(17, 0);
    const parent = t.a.parent!;
    parent.setChildren([t.b]);
    t.frame();
    t.frame();
    expect([dropMark(t.b), t.layers.layers.length, t.key('Escape')]).toEqual([null, 1, 'pass']);
    t.send('up', 1, 0);
    parent.setChildren([t.a, t.b]);
    t.frame();
    t.drag(17, 0);
    expect(dropMark(t.b)).toBe(0);
    parent.setChildren([t.a]);
    t.frame();
    expect([dropMark(t.b), t.state().drag!.target]).toEqual([null, null]);
    t.send('up', 17, 0);
    expect(t.calls.onMove).not.toHaveBeenCalled();
  });

  it('keeps its own things in order when the host throws', () => {
    const canDrop = (): boolean => {
      throw new Error('no');
    };
    const t = setup({}, { canDrop });
    t.drag(10, 0);
    expect(() => t.pointer('move', 17, 0)).toThrow('no');
    expect([dropMark(t.a), dropMark(t.b)]).toEqual([null, null]);
    expect(() => t.pointer('up', 17, 0)).toThrow('no');
    expect([t.state().drag, t.calls.onMove.mock.calls]).toEqual([null, []]);
  });

  it('needs `onMove`, the left button, and a press that began here', () => {
    const t = setup({ onMove: undefined });
    t.drag(10, 0);
    expect(t.ghost()).toBeNull();
    t.send('up', 10, 0);
    t.set({ onMove: t.calls.onMove });
    t.drag(10, 0, { button: 2 });
    expect(t.ghost()).toBeNull();
    t.send('up', 10, 0, { button: 2 });
    t.send('move', 1, 0);
    t.send('move', 10, 0);
    t.send('up', 10, 0);
    expect([t.ghost(), t.calls.onMove.mock.calls]).toEqual([null, []]);
  });

  it('nothing is carried out of a closing window', () => {
    const t = setup();
    const win = createNode(windowControl, { title: 'W', width: 34, height: 10 });
    win.setChildren([t.a.parent!]);
    t.node.setChildren([win]);
    for (let i = 1; i < 20; i++) t.frame(1000 + i * 50);
    const { x, y } = t.a.rect;
    t.send('down', x + 1, y);
    t.send('move', x + 10, y);
    expect(t.ghost()!.shown).toBe(true);
    win.update({ ...win.props, open: false });
    t.frame(3000);
    expect(win.shown).toBe(true);
    t.pointer('up', x + 10, y);
    expect([t.state().drag, t.calls.onMove.mock.calls]).toEqual([null, []]);
  });
});

describe('keys', () => {
  function focused(first: Partial<Props> = {}) {
    const t = setup(first);
    t.input.focus(t.a);
    t.frame();
    return t;
  }

  it('move inside, and on at the edge', () => {
    const t = focused({ defaultSelected: 1 });
    t.key('ArrowDown');
    t.key('ArrowLeft');
    expect(t.state().cursor).toBe(3);
    t.key('ArrowRight');
    t.key('ArrowRight');
    expect([t.state().cursor, t.input.focused]).toEqual([5, t.a]);
    t.key('ArrowRight');
    expect(t.input.focused).toBe(t.b);
  });

  it('Enter and Space select and activate, not a disabled slot', () => {
    const t = focused();
    t.key('ArrowRight');
    t.key('Enter');
    expect([t.calls.onSelect.mock.calls, t.calls.onActivate.mock.calls]).toEqual([[[1]], [[1, COINS]]]);
    t.key('ArrowRight');
    t.key(' ');
    expect([t.calls.onSelect.mock.lastCall, t.calls.onActivate.mock.calls.length]).toEqual([[2], 1]);
    for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowDown']) t.key(key);
    expect([t.key('Enter'), t.calls.onSelect.mock.calls.length]).toEqual(['used', 2]);
  });

  it('the menu key asks for the menu of the cursor', () => {
    const t = focused();
    t.key('ContextMenu');
    t.key('F10', { shift: true });
    const call = [{ grid: 'bag', index: 0 }, SWORD, { x: 0, y: 0, cols: 4, rows: 2 }];
    expect([t.calls.onContext.mock.calls, t.key('F10')]).toEqual([[call, call], 'pass']);
  });

  it('a press puts the cursor where it is, without selecting before the click', () => {
    const t = setup({ defaultSelected: 0 });
    t.input.focus(t.b);
    t.send('down', 10, 3);
    expect([t.input.focused, t.state().cursor, t.calls.onSelect.mock.calls]).toEqual([t.a, 5, []]);
    t.send('up', 10, 3);
    expect(t.calls.onSelect.mock.calls).toEqual([[5]]);
  });

  it('never reach a slot that is gone or cut off', () => {
    const t = focused({ defaultSelected: 5 });
    expect(t.state().cursor).toBe(5);
    t.set({ rows: 1 });
    expect(t.state().cursor).toBe(2);
    t.set({ width: 9 });
    t.key('Enter');
    expect(t.calls.onActivate.mock.lastCall).toEqual([0, SWORD]);
    t.key('ArrowRight');
    t.key('ArrowRight');
    expect([t.state().cursor, t.input.focused]).toEqual([1, t.b]);
    for (const size of [{ width: 0 }, { width: 9, rows: 0, height: 4 }]) {
      t.set(size);
      expect(t.input.focus(t.a)).toBe(false);
    }
  });
});

describe('tooltips', () => {
  it('follow the pointer from slot to slot', () => {
    const t = setup();
    t.send('move', 1, 0);
    vi.advanceTimersByTime(300);
    t.send('move', 2, 1);
    t.wait(100);
    expect([textOf(t.tip())?.[1], t.tip()!.rect]).toEqual(['│ A sword │', { x: 0, y: 2, cols: 11, rows: 3 }]);
    t.send('move', 5, 0);
    expect(t.tip()).toBeNull();
    t.wait(400);
    expect(textOf(t.tip())?.[1]).toBe('│ Money │');
    // Equal items in a new list keep it.
    t.set({ items: ITEMS.map((item) => item && { ...item }) });
    expect(t.tip()).not.toBeNull();
    t.set({ items: [SWORD, { ...COINS, tooltip: 'Gold' }] });
    expect(textOf(t.tip())?.[1]).toBe('│ Gold │');
    t.send('move', 10, 0);
    t.wait(400);
    expect(t.tip()).toBeNull();
  });

  it('stay away during a drag', () => {
    const t = setup();
    t.drag(10, 0);
    t.send('move', 5, 0);
    t.wait(1000);
    expect([t.tip(), vi.getTimerCount()]).toEqual([null, 0]);
  });

  it('show for the cursor, and go with the focus', () => {
    const t = setup();
    t.input.focus(t.a);
    t.wait(400);
    expect(textOf(t.tip())?.[1]).toBe('│ A sword │');
    t.key('ArrowRight');
    t.wait(400);
    expect(textOf(t.tip())?.[1]).toBe('│ Money │');
    t.input.focus(null);
    t.frame();
    expect(t.tip()).toBeNull();
    t.input.focus(t.a);
    t.node.setChildren([createNode(button, { label: 'x' })]);
    t.frame();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a hand that shakes', () => {
  it('still clicks an item that never left its slot', () => {
    const t = setup();
    t.drag(2, 0);
    expect(t.ghost()).not.toBeNull();
    t.send('up', 2, 0);
    expect([t.calls.onSelect.mock.calls, t.calls.onMove.mock.calls, t.ghost()]).toEqual([[[0]], [], null]);
  });

  it('is no click after the pointer left the slot, or after Escape', () => {
    const t = setup();
    t.drag(6, 0);
    t.send('move', 1, 0);
    t.send('up', 1, 0);
    t.drag(2, 0);
    t.key('Escape');
    t.send('up', 2, 0);
    expect([t.calls.onSelect.mock.calls, t.calls.onMove.mock.calls]).toEqual([[], []]);
  });
});

it('lights the slot that a scroll brings under a resting pointer', () => {
  const grid = createNode(itemGrid, { name: 'bag', columns: 1, rows: 5, items: ITEMS });
  const box = createNode(scrollBox, { height: 6, width: 8 });
  box.setChildren([grid]);
  const t = testControl(row, {}, { children: [box] });
  t.pointer('move', 1, 0);
  t.frame();
  const state = () => grid.view.state as ItemGridState;
  expect(state().hover).toBe(0);
  t.wheel(1, 0, 3);
  t.frame();
  t.frame();
  expect(state().hover).toBe(1);
  vi.advanceTimersByTime(400);
  t.frame();
  expect(state().tip?.index).toBe(1);
});

it('has a tooltip for an item that comes while the pointer rests', () => {
  const t = setup();
  t.send('move', 1, 0);
  t.wait(100);
  t.set({ items: [] });
  t.wait(900);
  expect(t.tip()).toBeNull();
  t.set({ items: ITEMS });
  t.wait(400);
  expect(t.tip()).not.toBeNull();
});

it('a tooltip changes with its text, and comes back for another item', () => {
  const t = setup();
  t.send('move', 1, 0);
  t.wait(400);
  t.set({ items: [{ ...SWORD, tooltip: 'Ready in 4 s' }] });
  expect(textOf(t.tip())!.join()).toContain('Ready in 4 s');
  t.set({ items: [COINS] });
  expect(t.tip()).toBeNull();
  t.wait(400);
  expect(textOf(t.tip())!.join()).toContain('Money');
});
