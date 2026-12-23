import { describe, expect, it, vi } from 'vitest';
import { defaultTheme } from '../theme/theme';
import type { NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { column } from './containers';
import { list, listOffset, listScroll, listSelected, stepSelection, type ListItem, type ListProps, type ListState, type ListStyle } from './list';

const { colors } = defaultTheme;
const many = (count: number): ListItem[] => Array.from({ length: count }, (_, i) => ({ id: `i${i}`, label: `Item ${i}` }));
const MIXED: ListItem[] = [
  { id: 'line', separator: true },
  { id: 'a', label: 'Apple' },
  { id: 'b', label: 'Bread', disabled: true },
  { id: 'c', label: 'Cheese' },
  { id: 'd', label: 'Dates', disabled: true },
];

function setup(props: Partial<NodeProps<ListProps, ListStyle>> = {}, size: { cols?: number; rows?: number } = {}) {
  const calls = { onChange: vi.fn(), onActivate: vi.fn(), onHover: vi.fn(), onScroll: vi.fn() };
  const t = testControl(list, { items: MIXED, ...calls, ...props }, size);
  return {
    ...t,
    calls,
    selected: () => listSelected(t.node)?.id ?? null,
    lines: () => t.text().split('\n').slice(0, t.node.rect.rows).map((line) => line.slice(0, t.node.rect.cols)),
    changes: () => calls.onChange.mock.calls.flat(),
    state: () => t.node.view.state as ListState,
  };
}

it('stepSelection skips what cannot be selected', () => {
  expect(stepSelection(MIXED, null, 1)).toBe(1);
  expect(stepSelection(MIXED, null, -1)).toBe(3);
  expect(stepSelection(MIXED, 1, 1)).toBe(3);
  expect(stepSelection(MIXED, 3, 1)).toBeNull();
  expect(stepSelection(MIXED, 1, -1)).toBeNull();
  // A page: onwards first, then back.
  expect(stepSelection(MIXED, 1, 10)).toBe(3);
  expect(stepSelection(many(10), 2, 4)).toBe(6);
  expect(stepSelection(many(10), 8, -20)).toBe(0);
  expect(stepSelection(many(10), 9, 5)).toBeNull();
  expect(stepSelection([], null, 1)).toBeNull();
  expect(stepSelection([{ id: 'x', disabled: true }], null, -1)).toBeNull();
});

it('listScroll keeps to the rows there are, and shows the selected one', () => {
  expect(listScroll(10, 4, 3, 9)).toBe(3);
  expect(listScroll(10, 4, 99, null)).toBe(6);
  expect(listScroll(3, 4, 2, 0)).toBe(0);
  expect(listScroll(10, 4, null, null)).toBe(0);
  expect(listScroll(10, 4, null, 3)).toBe(0);
  expect(listScroll(10, 4, null, 7)).toBe(4);
});

describe('look', () => {
  it('has glyphs, hints, marks and lines', () => {
    const t = setup({
      items: [
        { id: 'open', label: 'Open', hint: 'Ctrl+O', glyph: '•' },
        { id: 'line', separator: true },
        { id: 'more', label: 'More', items: [] },
      ],
    });
    expect(t.lines()).toEqual([' • Open  Ctrl+O   ', '──────────────────', '   More         ► ']);
    expect(t.cell(9, 0)!.fg).toBe(colors.textDim);
  });

  it('cuts labels, and drops a hint without room', () => {
    expect(setup({ items: [{ id: 'a', label: 'A long label', hint: 'F1' }], width: 10 }).lines()).toEqual([' A l…  F1 ']);
    expect(setup({ items: [{ id: 'a', label: 'Long', hint: 'Ctrl+S' }], width: 7 }).lines()).toEqual([' Long  ']);
  });

  it('has a bar when there is more than fits', () => {
    const t = setup({ items: many(8), height: 4 });
    expect(t.lines()).toEqual([' Item 0▲', ' Item 1█', ' Item 2░', ' Item 3▼']);
  });

  it('shows the selection, the pointer and what is disabled', () => {
    const t = setup({ value: 'a' });
    const look = (y: number) => {
      const { bg, fg } = t.cell(1, y)!;
      return [bg, fg];
    };
    expect(look(1)).toEqual([colors.pressed, colors.text]);
    expect(look(2)).toEqual([0, colors.disabled]);
    t.pointer('move', 2, 3);
    t.input.focus(t.node);
    t.frame();
    expect(look(1)).toEqual([colors.accent, colors.accentText]);
    expect(look(3)).toEqual([colors.hover, colors.text]);
    t.pointer('move', 2, 2);
    t.frame();
    expect([look(2)[0], look(3)[0]]).toEqual([0, 0]);
  });
});

describe('keys', () => {
  it('moves over what can be selected and leaves the key at the ends', () => {
    const t = setup();
    t.input.focus(t.node);
    expect(t.selected()).toBe('a');
    expect(t.node.def.onKey!(t.node.view, { key: 'ArrowUp', code: '', repeat: false, shift: false, ctrl: false, alt: false, meta: false })).toBe(false);
    t.key('ArrowDown');
    expect(t.selected()).toBe('c');
    t.key('ArrowDown', { ctrl: true });
    t.key('Home');
    t.key('End');
    t.key('PageUp');
    expect(t.changes()).toEqual(['a', 'c', 'a', 'c', 'a']);
  });

  it('hands the arrows on to the control below at the end', () => {
    const [a, b] = [createNode(list, { items: many(2) }), createNode(button, { label: 'B' })];
    const t = testControl(column, {}, { children: [a, b] });
    t.input.focus(a);
    t.key('ArrowDown');
    expect(t.input.focused).toBe(a);
    t.key('ArrowDown');
    expect(t.input.focused).toBe(b);
  });

  it('goes round with wrap', () => {
    const t = setup({ wrap: true });
    t.input.focus(t.node);
    t.key('ArrowUp');
    t.key('ArrowDown');
    expect(t.changes()).toEqual(['a', 'c', 'a']);
    const one = setup({ wrap: true, items: many(1) });
    one.input.focus(one.node);
    expect(one.key('ArrowDown')).toBe('used');
    expect(one.changes()).toEqual(['i0']);
  });

  it('scrolls to the selection, also for several keys in one frame', () => {
    const t = setup({ items: many(12), height: 4 });
    t.input.focus(t.node);
    for (let i = 0; i < 5; i++) t.key('ArrowDown');
    t.key('PageDown');
    t.frame();
    expect([t.selected(), listOffset(t.node)]).toEqual(['i8', 5]);
    t.key('Home');
    expect(listOffset(t.node)).toBe(0);
    // Only the wheel and the bar report it.
    expect(t.calls.onScroll).not.toHaveBeenCalled();
  });

  it('activates with Enter and Space', () => {
    const t = setup();
    t.input.focus(t.node);
    t.key('Enter');
    t.key(' ');
    t.key('Enter', { repeat: true });
    expect(t.calls.onActivate.mock.calls).toEqual([['a', MIXED[1]], ['a', MIXED[1]]]);
  });

  it('takes no focus without anything to select', () => {
    const t = setup({ items: [MIXED[0], MIXED[2]] });
    expect(t.input.focus(t.node)).toBe(false);
  });
});

describe('pointer', () => {
  it('selects on a click and activates on the second', () => {
    const t = setup();
    t.click(2, 3);
    t.click(2, 2);
    t.click(2, 0);
    t.click(2, 1, 2);
    expect([t.selected(), t.changes()]).toEqual(['c', ['c']]);
    expect(t.calls.onActivate).not.toHaveBeenCalled();
    for (const time of [9000, 9100]) for (const type of ['down', 'up'] as const) t.pointer(type, 2, 1, { time });
    expect(t.calls.onActivate.mock.calls).toEqual([['a', MIXED[1]]]);
  });

  it('activates on one click with activateOnClick', () => {
    const t = setup({ activateOnClick: true });
    t.click(2, 3);
    expect(t.calls.onActivate).toHaveBeenCalledTimes(1);
  });

  it('selects by hovering, and takes the focus only when the UI has the keyboard', () => {
    const t = setup({ hoverSelects: true });
    t.pointer('move', 2, 3);
    t.pointer('move', 2, 2);
    expect([t.selected(), t.calls.onHover.mock.calls, t.input.focused]).toEqual(['c', [['c']], null]);
    const other = createNode(button, { label: 'B', y: 6 });
    t.ui.root.setChildren([t.node, other]);
    t.frame();
    t.input.focus(other);
    t.pointer('move', 2, 1);
    expect([t.selected(), t.input.focused]).toEqual(['a', t.node]);
  });

  it('does not first select another item when a press gives it the focus', () => {
    const other = createNode(button, { label: 'B' });
    const onChange = vi.fn();
    const node = createNode(list, { items: many(4), onChange });
    const t = testControl(column, {}, { children: [other, node] });
    t.input.focus(other);
    t.click(2, 3);
    expect([t.input.focused, onChange.mock.calls]).toEqual([node, [['i2']]]);
  });

  it('scrolls with the wheel and hands it on at the end', () => {
    const t = setup({ items: many(8), height: 4 });
    t.wheel(1, 1, 1);
    t.wheel(1, 1, 1);
    expect(listOffset(t.node)).toBe(2);
    t.wheel(1, 1, 9);
    t.wheel(1, 1, 1);
    expect(t.calls.onScroll.mock.calls.flat()).toEqual([1, 2, 4]);
    expect(t.changes()).toEqual([]);
  });

  it('scrolls with the bar, selecting nothing', () => {
    const t = setup({ items: many(20), height: 5, activateOnClick: true });
    const bar = t.node.rect.cols - 1;
    t.click(bar, 4);
    expect(listOffset(t.node)).toBe(1);
    t.pointer('down', bar, 1 + 1);
    t.frame();
    t.pointer('up', 2, 2);
    t.pointer('down', bar, 4);
    t.pointer('move', 2, 2);
    t.pointer('up', 2, 2);
    expect(t.state().grab).toBeNull();
    t.frame();
    expect([t.changes(), t.calls.onActivate.mock.calls]).toEqual([[], []]);
    t.wheel(1, 1, -99);
    t.pointer('down', bar, 1);
    t.pointer('move', bar + 3, 4);
    expect(listOffset(t.node)).toBe(15);
    t.pointer('up', bar + 3, 4);
  });
});

describe('a value held by the host', () => {
  it('only asks', () => {
    const t = setup({ value: 'a' });
    t.click(2, 3);
    expect([t.selected(), t.changes()]).toEqual(['a', ['c']]);
    t.node.update({ ...t.node.props, value: null });
    expect(t.selected()).toBeNull();
  });

  it('is scrolled to when it changes, not when an equal list is given', () => {
    const t = setup({ items: many(20), height: 4, value: 'i0' });
    t.node.update({ ...t.node.props, value: 'i10' });
    t.frame();
    expect(listOffset(t.node)).toBe(7);
    t.wheel(1, 1, -5);
    t.node.update({ ...t.node.props, items: many(20) });
    t.frame();
    expect(listOffset(t.node)).toBe(2);
    t.node.update({ ...t.node.props, items: many(20).slice(1) });
    t.frame();
    expect(listOffset(t.node)).toBe(6);
  });
});

it('starts at defaultValue, scrolled to it', () => {
  const t = setup({ items: many(20), height: 4, defaultValue: 'i9' });
  expect([t.selected(), listOffset(t.node), t.lines()[3]]).toEqual(['i9', 6, ' Item 9 ▼']);
});

it('stays where it is when a press on its bar or a finger gives it the focus', () => {
  const other = createNode(button, { label: 'B' });
  const onChange = vi.fn();
  const node = createNode(list, { items: many(40), onChange, width: 12, height: 4 });
  const t = testControl(column, {}, { children: [other, node] });
  t.input.focus(other);
  t.wheel(2, 2, 20);
  t.frame();
  const top = listOffset(node);
  expect(top).toBe(20);
  t.pointer('down', 11, 3);
  t.pointer('up', 11, 3);
  t.frame();
  expect(t.input.focused).toBe(node);
  expect(onChange).not.toHaveBeenCalled();
  t.input.focus(other);
  expect(listSelected(node)).toBeNull();
  const from = listOffset(node);
  t.pointer('down', 2, 2, { kind: 'touch' });
  t.pointer('up', 2, 2, { kind: 'touch' });
  expect(onChange.mock.calls).toEqual([[`i${from + 1}`]]);
});
