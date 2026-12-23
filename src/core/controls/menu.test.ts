import { describe, expect, it, vi } from 'vitest';
import type { UiNode } from '../ui/node';
import { LAYER_ORDER, type NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { stack } from './containers';
import { list, listOffset, listSelected, type ListItem } from './list';
import { menu, type MenuProps, type MenuStyle } from './menu';
import { windowControl } from './window';

const ITEMS: ListItem[] = [
  { id: 'new', label: 'New' },
  { id: 'open', label: 'Open', items: [
    { id: 'disk', label: 'Disk' },
    { id: 'recent', label: 'Recent', items: [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }] },
    { id: 'tape', label: 'Tape', disabled: true },
  ] },
  { id: 'line', separator: true },
  { id: 'share', label: 'Share', items: [{ id: 'mail', label: 'Mail' }] },
  { id: 'none', label: 'None', items: [] },
  { id: 'quit', label: 'Quit' },
];

/** A menu next to a button at 2, 0, on a 40 x 12 screen. The pointer takes grid cells. */
function setup(props: Partial<NodeProps<MenuProps, MenuStyle>> = {}, at: { x: number; y: number } = { x: 2, y: 0 }) {
  const calls = { onSelect: vi.fn(), onClose: vi.fn() };
  const opener = createNode(button, { label: 'File', ...at });
  const node = createNode(menu, { open: true, items: ITEMS, anchor: opener, ...calls, ...props });
  const t = testControl(stack, { width: 'fill', height: 'fill' }, { cols: 40, rows: 12, children: [opener, node] });
  /** The open levels, from the menu inwards. */
  const levels = (): UiNode[] => {
    const found: UiNode[] = [];
    for (let level: UiNode | undefined = node; level?.shown; level = level.children.find(({ def }) => def.name === 'menu')) found.push(level);
    return found;
  };
  const listIn = (level: UiNode) => level.children.find(({ def }) => def === list)!;
  return {
    ...t, calls, node, opener, levels,
    place: (i: number) => {
      const { x, y, cols, rows } = levels()[i].rect;
      return [x, y, cols, rows];
    },
    /** Which level has the focus, and the selected item there. */
    focus: () => {
      const i = levels().findIndex((level) => listIn(level) === t.input.focused);
      return i < 0 ? null : [i, listSelected(t.input.focused!)?.id];
    },
    list: (i: number) => listIn(levels()[i]),
    lines: (i: number) => levels()[i].layer!.buffer.toText().split('\n'),
    move: (x: number, y: number) => {
      t.pointer('move', x, y);
      t.frame();
    },
    press: (...keys: string[]) => {
      for (const key of keys) {
        t.key(key);
        t.frame();
      }
    },
    show: (open: boolean) => {
      node.update({ ...node.props, open });
      t.frame();
    },
  };
}

describe('place', () => {
  it('opens below its anchor with everything it holds', () => {
    const t = setup();
    expect(t.place(0)).toEqual([2, 1, 11, 8]);
    expect(t.lines(0)).toEqual([
      '┌─────────┐', '│ New     │', '│ Open  ► │', '│─────────│', '│ Share ► │', '│ None  ► │', '│ Quit    │', '└─────────┘',
    ]);
    expect(t.node.layer!.order).toBe(LAYER_ORDER.popup);
    expect([t.focus(), t.input.modal]).toEqual([[0, 'new'], t.node]);
  });

  it('flips at the edges, and is centred without an anchor', () => {
    expect(setup({}, { x: 30, y: 11 }).place(0)).toEqual([29, 3, 11, 8]);
    expect(setup({ side: 'right' }, { x: 32, y: 2 }).place(0)).toEqual([21, 2, 11, 8]);
    expect(setup({ align: 'end' }, { x: 20, y: 0 }).place(0)).toEqual([17, 1, 11, 8]);
    expect(setup({ anchor: undefined }).place(0)).toEqual([14, 2, 11, 8]);
    expect(setup({ anchor: { current: null }, x: 1, y: 2 }).place(0)).toEqual([1, 2, 11, 8]);
    expect(setup({ anchor: { x: 5, y: 3 } }).place(0)).toEqual([5, 3, 11, 8]);
  });

  it('has a long list scroll', () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ id: `i${i}`, label: `Item ${i}` }));
    const t = setup({ items });
    expect(t.place(0).slice(1)).toEqual([1, 11, 11]);
    t.press('End');
    expect(t.lines(0)[9]).toContain('Item 29');
  });

  it('opens a submenu level with its item, also in a scrolled list and at the right edge', () => {
    const t = setup();
    t.move(4, 3);
    expect(t.place(1)).toEqual([13, 2, 12, 5]);
    t.move(14, 4);
    expect(t.place(2)).toEqual([25, 3, 7, 4]);
    const right = setup({}, { x: 30, y: 0 });
    right.move(32, 3);
    expect(right.place(1)).toEqual([17, 2, 12, 5]);
    const long = setup({ items: [...Array.from({ length: 20 }, (_, i) => ({ id: `i${i}` })), { id: 'last', items: ITEMS.slice(0, 1) }] });
    long.press('End', 'ArrowRight');
    expect(listOffset(long.list(0))).toBe(12);
    expect(long.place(1)[1]).toBe(1 + 1 + 8 - 1);
  });
});

describe('by mouse', () => {
  it('opens a submenu on hover, and another row switches it', () => {
    const t = setup();
    t.move(4, 3);
    expect([t.levels().length, t.focus()]).toEqual([2, [0, 'open']]);
    t.move(4, 5);
    expect([t.levels().length, t.lines(1)[1]]).toEqual([2, '│ Mail │']);
    t.move(4, 2);
    expect(t.levels()).toHaveLength(1);
    // One with nothing in it stays shut.
    t.move(4, 6);
    t.click(4, 6);
    t.frame();
    expect([t.levels().length, t.calls.onSelect.mock.calls.length]).toEqual([1, 0]);
  });

  it('chooses in a submenu beside the menu, one and two levels deep', () => {
    const t = setup();
    t.move(4, 3);
    t.move(16, 3);
    expect(t.focus()).toEqual([1, 'disk']);
    t.click(16, 3);
    expect(t.calls.onSelect.mock.calls).toEqual([['disk', ITEMS[1].items![0]]]);
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
    t.move(16, 4);
    t.move(27, 5);
    expect(t.focus()).toEqual([2, 'two']);
    t.click(27, 5);
    expect(t.calls.onSelect.mock.lastCall![0]).toBe('two');
    expect(t.calls.onClose).toHaveBeenCalledTimes(2);
  });

  it('does nothing on a disabled item, a line or a frame', () => {
    const t = setup();
    t.move(4, 3);
    t.click(16, 5);
    t.click(4, 4);
    t.click(13, 2);
    expect([t.calls.onSelect, t.calls.onClose].map((fn) => fn.mock.calls.length)).toEqual([0, 0]);
  });

  it('closes as a whole on a press outside every level, which does nothing else', () => {
    const onClick = vi.fn();
    const t = setup();
    t.opener.update({ ...t.opener.props, onClick });
    t.move(4, 3);
    t.move(16, 4);
    expect(t.levels()).toHaveLength(3);
    t.click(3, 0);
    expect([t.calls.onClose, t.calls.onSelect, onClick].map((fn) => fn.mock.calls.length)).toEqual([1, 0, 0]);
  });

  it('opens on a click, for a finger, and scrolling closes a submenu', () => {
    const items = [...ITEMS.slice(0, 2), ...Array.from({ length: 20 }, (_, i) => ({ id: `i${i}`, label: `Item ${i}` }))];
    const t = setup({ items });
    for (const type of ['down', 'up'] as const) t.pointer(type, 4, 3, { kind: 'touch' });
    t.frame();
    expect(t.focus()).toEqual([1, 'disk']);
    t.wheel(4, 4, 1);
    t.frame();
    expect(t.levels()).toHaveLength(1);
  });

  it('closes even when onSelect throws', () => {
    const t = setup({ onSelect: () => { throw new Error('broken'); } });
    expect(() => t.click(4, 2)).toThrow('broken');
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('by keyboard', () => {
  it('goes in with Right and Enter and back one level with Left and Escape', () => {
    const t = setup();
    t.press('ArrowDown');
    expect(t.levels()).toHaveLength(1);
    t.press('ArrowRight');
    expect(t.focus()).toEqual([1, 'disk']);
    t.press('ArrowDown', 'Enter');
    expect(t.focus()).toEqual([2, 'one']);
    t.press('ArrowLeft');
    expect([t.levels().length, t.focus()]).toEqual([2, [1, 'recent']]);
    t.key('Escape', { repeat: true });
    t.frame();
    expect(t.levels()).toHaveLength(2);
    t.press('Escape');
    expect([t.levels().length, t.focus()]).toEqual([1, [0, 'open']]);
    t.press('ArrowLeft');
    expect(t.calls.onClose).not.toHaveBeenCalled();
    t.press('Escape');
    expect(t.calls.onClose).toHaveBeenCalledTimes(1);
  });

  it('goes into a submenu that the mouse opened, and closes it from outside', () => {
    const t = setup();
    t.move(4, 3);
    t.press('ArrowRight');
    expect(t.focus()).toEqual([1, 'disk']);
    t.press('ArrowLeft');
    t.move(5, 3);
    expect([t.levels().length, t.focus()]).toEqual([2, [0, 'open']]);
    t.press('Escape');
    expect([t.levels().length, t.calls.onClose.mock.calls.length]).toEqual([1, 0]);
  });

  it('counts keys that come before the next frame', () => {
    const t = setup();
    for (const key of ['ArrowDown', 'ArrowRight', 'ArrowRight']) t.key(key);
    t.frame();
    expect(t.focus()).toEqual([1, 'disk']);
  });

  it('keeps the focus in a level at its ends', () => {
    const t = setup();
    t.press('ArrowDown', 'ArrowRight', 'ArrowUp', 'Tab');
    expect(t.focus()).toEqual([1, 'disk']);
    t.press('ArrowDown', 'ArrowDown', 'ArrowDown');
    expect(t.focus()).toEqual([1, 'recent']);
  });

  it('gives the focus back, and starts again at the top', () => {
    const t = setup({ open: false });
    t.input.focus(t.opener);
    t.show(true);
    t.press('ArrowDown', 'ArrowRight');
    t.show(false);
    expect([t.levels(), t.input.focused, t.input.modal, t.layers.layers.length]).toEqual([[], t.opener, null, 1]);
    t.show(true);
    expect([t.levels().length, t.focus()]).toEqual([1, [0, 'new']]);
  });
});

it('gives its look and its order to its submenus', () => {
  const t = setup({ style: { background: '#123456', frame: 'double' }, layer: 600 });
  t.move(4, 3);
  const [root, sub] = t.levels().map((level) => level.layer!);
  expect(sub.buffer.get(0, 0)).toEqual(root.buffer.get(0, 0));
  expect(sub.buffer.get(1, 1)?.bg).toBe(0x123456ff);
  expect(t.layers.layers.slice(-2)).toEqual([root, sub]);
});

it('goes along with the window that its anchor is in', () => {
  const calls = { onClose: vi.fn(), onSelect: vi.fn() };
  const opener = createNode(button, { label: 'File' });
  const node = createNode(menu, { open: true, items: ITEMS, anchor: opener, ...calls });
  const [front, holder] = [createNode(windowControl, { x: 20, y: 6 }), createNode(windowControl, { x: 0, y: 0 })];
  holder.setChildren([opener, node]);
  const t = testControl(stack, {}, { cols: 40, rows: 12, children: [holder, front] });
  for (const time of [500, 1000, 1500]) t.frame(time);
  expect([node.rect.x, node.rect.y]).toEqual([1, 2]);
  holder.update({ x: 5, y: 1 });
  t.frame();
  expect([node.rect.x, node.rect.y, node.layer!.x]).toEqual([6, 3, 6]);
  t.ui.raise(opener);
  t.frame();
  expect(t.layers.layers.slice(1)).toEqual([front.layer, holder.layer, node.layer]);
  // It has no closing animation: it goes when the window starts to close, and takes no more keys.
  holder.update({ x: 5, y: 1, open: false });
  t.frame();
  expect([holder.shown, node.shown, t.input.modal, t.input.hasKeyboard]).toEqual([true, false, null, false]);
  t.key('Enter');
  expect(calls.onSelect).not.toHaveBeenCalled();
});

it('is chosen from once, also when the next key comes before the next frame', () => {
  const t = setup();
  t.calls.onClose.mockImplementation(() => t.node.update({ ...t.node.props, open: false }));
  t.key('Enter');
  t.key('Enter');
  expect([t.calls.onSelect.mock.calls.length, t.calls.onClose.mock.calls.length]).toEqual([1, 1]);
  t.frame();
  expect([t.node.shown, t.input.modal]).toEqual([false, null]);
});

it('forgets a submenu whose item can no longer open it', () => {
  const t = setup();
  t.key('ArrowDown');
  t.key('ArrowRight');
  t.frame();
  expect(t.levels()).toHaveLength(2);
  t.node.update({ ...t.node.props, items: ITEMS.map((item) => ({ ...item, disabled: item.id === 'open' })) });
  t.frame();
  expect(t.levels()).toHaveLength(1);
  t.key('Escape');
  expect(t.calls.onClose).toHaveBeenCalledTimes(1);
  t.node.update({ ...t.node.props, items: ITEMS });
  t.frame();
  t.frame();
  expect(t.levels()).toHaveLength(1);
});
