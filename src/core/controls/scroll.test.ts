import { describe, expect, it, vi } from 'vitest';
import type { ControlDef, NodeProps } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { column } from './containers';
import { draw } from './draw';
import { itemGrid } from './itemGrid';
import { list } from './list';
import { scrollBox, scrollBoxTo, type ScrollProps, type ScrollState, type ScrollStyle } from './scroll';

/** A numbered row that takes the keyboard. */
const item: ControlDef<{ n: number }> = {
  name: 'item',
  defaults: { height: 1 },
  focusable: () => true,
  paint: (c, painter) => painter.text(0, 0, String(c.props.n)),
};
const items = (count: number, from = 0): UiNode[] => Array.from({ length: count }, (_, i) => createNode(item, { n: from + i }));

/** 5 rows high; `count` rows inside. */
function setup(count: number, props: NodeProps<ScrollProps, ScrollStyle> = {}) {
  const t = testControl(scrollBox, { width: 6, ...props }, { children: items(count) });
  const top = () => t.node.view.content!.scroll.y;
  return {
    ...t,
    top,
    /** Do something and draw. */
    after<T>(run: () => T): T {
      const result = run();
      t.frame();
      return result;
    },
    rows: () => t.text().split('\n').map((line) => line.trimEnd()),
    view: t.node.view as Parameters<typeof scrollBoxTo>[0],
    state: () => t.node.view.state as ScrollState,
  };
}

it('has a bar only when there is more than fits', () => {
  const s = setup(5);
  expect(s.rows()).toEqual(['0', '1', '2', '3', '4']);
  expect(s.node.def.focusable!(s.node.view)).toBe(false);
  s.after(() => s.node.setChildren(items(10)));
  expect(s.rows()).toEqual(['0    ▲', '1    █', '2    ░', '3    ░', '4    ▼']);
  expect(s.node.def.focusable!(s.node.view)).toBe(true);
});

it('scrolls with the wheel and hands it on at the ends', () => {
  const onWheel = vi.fn(() => true);
  const inner = createNode(scrollBox, { width: 'fill' });
  inner.setChildren(items(8));
  const t = testControl({ ...column, onWheel }, { width: 6, height: 5 }, { children: [inner] });
  const top = () => inner.view.content!.scroll.y;
  t.wheel(1, 1, -1);
  expect(onWheel).toHaveBeenCalledTimes(1);
  // Two before the next frame both count.
  t.wheel(1, 1, 1);
  t.wheel(1, 1, 1);
  t.frame();
  expect(top()).toBe(2);
  t.wheel(1, 1, 9);
  t.frame();
  expect(top()).toBe(3);
  expect(onWheel).toHaveBeenCalledTimes(1);
  t.wheel(1, 1, 1);
  t.wheel(1, 1, 0, 1);
  expect(onWheel).toHaveBeenCalledTimes(3);
});

it('scrolls with the bar', () => {
  const s = setup(30);
  s.after(() => s.click(5, 4));
  expect(s.top()).toBe(1);
  s.after(() => s.click(5, 3));
  expect(s.top()).toBe(5);
  s.after(() => s.click(5, 0));
  expect(s.top()).toBe(4);
  expect(s.state().grab).toBeNull();

  s.pointer('down', 5, 2);
  expect(s.state().grab).toBe(0);
  s.after(() => s.pointer('move', 9, 40));
  expect(s.top()).toBe(25);
  s.after(() => s.pointer('move', 9, -40));
  expect(s.top()).toBe(0);
  s.pointer('up', 9, -40);
  s.after(() => s.pointer('move', 5, 3));
  expect([s.top(), s.state().grab]).toEqual([0, null]);
  s.after(() => s.click(5, 4, 2));
  s.after(() => s.click(3, 4));
  expect(s.top()).toBe(0);
});

it('scrolls with keys, and leaves the arrows to the focus at an end', () => {
  const s = setup(12);
  s.input.focus(s.node);
  s.frame();
  expect(s.cell(5, 1)?.fg).toBe(s.ui.theme.colors.accent);
  const press = (key: string) => {
    s.after(() => s.key(key));
    return s.top();
  };
  expect(['ArrowDown', 'PageDown', 'End', 'ArrowUp', 'PageUp', 'Home'].map(press)).toEqual([1, 5, 7, 6, 2, 0]);
  expect(s.after(() => s.key('End', { ctrl: true }))).toBe('pass');
  expect(s.top()).toBe(0);
});

it('leaves an arrow at an end to the focus', () => {
  const box = createNode(scrollBox, { width: 6 });
  box.setChildren([createNode(draw, { height: 9, draw: () => {} })]);
  const below = createNode(item, { n: 1 });
  const t = testControl(column, { height: 5 }, { children: [box, below] });
  t.input.focus(box);
  for (let i = 0; i < 5; i++) t.key('ArrowDown');
  expect(t.input.focused).toBe(box);
  t.key('ArrowDown');
  expect(t.input.focused).toBe(below);
});

describe('stickToEnd', () => {
  it('follows until the user scrolls up, and again from the end', () => {
    const s = setup(3, { stickToEnd: true });
    const grow = (count: number) => s.after(() => s.node.setChildren(items(count)));
    grow(8);
    expect(s.top()).toBe(3);
    s.after(() => s.wheel(1, 1, -1));
    grow(9);
    expect(s.top()).toBe(2);
    s.after(() => s.wheel(1, 1, 9));
    grow(20);
    expect(s.top()).toBe(15);
  });

  it('follows again when the end comes to the view', () => {
    const s = setup(20, { stickToEnd: true });
    s.after(() => s.wheel(1, 1, -4));
    s.after(() => s.node.setChildren(items(2)));
    s.frame();
    s.after(() => s.node.setChildren(items(9)));
    expect(s.top()).toBe(4);
    s.frame();
    s.frame();
    const { version } = s.node.layer!.buffer;
    s.frame();
    expect(s.node.layer!.buffer.version).toBe(version);
  });

  it('can be switched without moving', () => {
    const s = setup(9, { stickToEnd: true });
    s.after(() => s.node.update({ width: 6 }));
    s.after(() => s.node.setChildren(items(12)));
    expect(s.top()).toBe(4);
    s.after(() => s.node.update({ width: 6, stickToEnd: true }));
    expect(s.top()).toBe(4);
    s.after(() => s.wheel(1, 1, 9));
    s.after(() => s.node.setChildren(items(14)));
    expect(s.top()).toBe(9);
  });
});

it('lets the host hold the offset', () => {
  const onChange = vi.fn();
  const s = setup(12, { offset: 3, onChange });
  expect(s.top()).toBe(3);
  s.after(() => s.wheel(1, 1, 2));
  expect(onChange.mock.calls).toEqual([[5]]);
  expect(s.top()).toBe(3);
  s.after(() => s.node.update({ ...s.node.props, offset: Infinity }));
  expect(s.top()).toBe(7);
  expect(scrollBoxTo(s.view, 99)).toBe(false);
});

it('starts at defaultOffset, and goes where it is told', () => {
  const onChange = vi.fn();
  const s = setup(12, { defaultOffset: 2, onChange });
  expect(s.top()).toBe(2);
  expect(s.after(() => scrollBoxTo(s.view, Infinity))).toBe(true);
  expect(s.top()).toBe(7);
  expect(scrollBoxTo(s.view, 7.9)).toBe(false);
  expect(onChange.mock.calls).toEqual([[7]]);
  expect(() => scrollBoxTo(s.view, NaN)).toThrow('NaN');
});

it('goes to the end of what was just added, and where it was told before it was drawn', () => {
  const s = setup(20);
  s.node.setChildren([...s.node.children, ...items(5, 20)]);
  expect(s.after(() => scrollBoxTo(s.view, Infinity))).toBe(true);
  expect(s.top()).toBe(20);

  const early = createNode(scrollBox, { width: 6 });
  early.setChildren(items(20));
  expect(scrollBoxTo(early.view as typeof s.view, 9)).toBe(true);
  const t = testControl(column, { height: 5 }, { children: [early] });
  expect(early.view.content!.scroll.y).toBe(9);
  early.setChildren(items(8));
  t.frame();
  t.frame();
  // An offset past the end is forgotten.
  early.setChildren(items(20));
  t.frame();
  expect(early.view.content!.scroll.y).toBe(3);
});

it('moves the focus with the arrows and follows it', () => {
  const s = setup(20);
  s.after(() => s.input.focus(s.node.children[0]));
  for (let i = 0; i < 8; i++) s.after(() => s.key('ArrowDown'));
  expect(s.input.focused).toBe(s.node.children[8]);
  expect(s.top()).toBe(4);
  // The wheel and a focus change between two frames.
  s.wheel(1, 1, -3);
  s.after(() => s.input.focus(s.node.children[9]));
  expect(s.top()).toBe(5);
});

it('does not get the focus from a press on a window over it', () => {
  const floating = createNode({ ...draw, name: 'floating', layer: 100, covers: true } as typeof draw, { width: 3, height: 1, x: 0, y: 0, draw: () => {} });
  const box = createNode(scrollBox, { width: 6 });
  box.setChildren([...items(9), floating]);
  const other = createNode(item, { n: 1 });
  const t = testControl(column, { height: 5 }, { children: [box, other] });
  t.input.focus(other);
  t.click(1, 0);
  expect(t.input.focused).toBe(other);
  t.click(5, 1);
  expect(t.input.focused).toBe(box);
});

it('shows a focused control inside it', () => {
  const s = setup(12);
  const focus = (i: number) => s.after(() => s.input.focus(s.node.children[i]));
  focus(6);
  expect(s.top()).toBe(2);
  focus(3);
  expect(s.top()).toBe(2);
  focus(1);
  expect(s.top()).toBe(1);
  // One higher than the view: its top.
  const tall = createNode(item, { n: 99, height: 9 });
  s.after(() => s.node.setChildren([...items(4), tall]));
  s.after(() => scrollBoxTo(s.view, 0));
  s.after(() => s.input.focus(tall));
  expect(s.top()).toBe(4);
});

it('follows the cursor of a control that is higher than itself, and stays put under a press', () => {
  const grid = createNode(itemGrid, { name: 'bag', columns: 2, rows: 6, items: [] });
  const choices = createNode(list, { items: Array.from({ length: 9 }, (_, i) => ({ id: String(i), label: String(i) })) });
  const box = createNode(scrollBox, { width: 12 });
  box.setChildren([grid, choices]);
  const t = testControl(column, { height: 5 }, { children: [box] });
  const top = () => box.view.content!.scroll.y;
  t.input.focus(grid);
  for (let i = 0; i < 4; i++) {
    t.key('ArrowDown');
    t.frame();
  }
  const { rows } = grid.rect;
  expect(top()).toBeGreaterThan(4);
  const before = top();
  t.input.focus(choices);
  t.frame();
  for (let i = 0; i < 8; i++) {
    t.key('ArrowDown');
    t.frame();
  }
  expect(top()).toBe(rows + 9 - 5);
  scrollBoxTo(box.view as Parameters<typeof scrollBoxTo>[0], before);
  t.frame();
  t.click(1, 1);
  t.frame();
  expect([t.input.focused, top()]).toEqual([grid, before]);
});
