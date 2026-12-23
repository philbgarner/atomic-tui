import { expect, it, vi } from 'vitest';
import { toColor } from '../buffer/color';
import { defaultTheme } from '../theme/theme';
import type { NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import type { ListItem } from './list';
import { radioGroup, type RadioGroupProps, type RadioGroupStyle } from './radioGroup';
import { scrollBox } from './scroll';

const ITEMS: ListItem[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'line', separator: true },
  { id: 'odd', label: 'Odd', disabled: true },
  { id: 'hard', label: 'Hard' },
];

function setup(props: Partial<NodeProps<RadioGroupProps, RadioGroupStyle>> = {}, cols = 30) {
  const onChange = vi.fn();
  const t = testControl(radioGroup, { items: ITEMS, onChange, ...props }, { cols });
  return {
    t,
    lines: () => t.text().split('\n').slice(0, t.node.rect.rows).map((line) => line.trimEnd()),
    changes: () => onChange.mock.calls.flat(),
  };
}

it('is a column, or a row that goes on below when it is too wide', () => {
  expect(setup({ defaultValue: 'hard' }).lines()).toEqual(['( ) Easy', '( ) Odd', '(•) Hard']);
  expect(setup({ direction: 'row' }).lines()).toEqual(['( ) Easy  ( ) Odd  ( ) Hard']);
  expect(setup({ direction: 'row' }, 20).lines()).toEqual(['( ) Easy  ( ) Odd', '( ) Hard']);
});

it('takes the entry that is clicked', () => {
  const s = setup({ direction: 'row' }, 20);
  s.t.click(3, 1);
  s.t.click(12, 0);
  s.t.click(8, 0);
  s.t.click(0, 0);
  s.t.pointer('down', 0, 1);
  s.t.pointer('up', 0, 4);
  expect(s.changes()).toEqual(['hard', 'easy']);
});

it('moves along with the arrows, and leaves at the ends', () => {
  const s = setup();
  s.t.input.focus(s.t.node);
  s.t.key('ArrowDown');
  s.t.key('ArrowDown');
  expect(s.changes()).toEqual(['easy', 'hard']);
  const after = vi.fn();
  s.t.input.subscribe(after);
  const other = createNode(radioGroup, { items: ITEMS, y: 4 });
  s.t.ui.root.setChildren([s.t.node, other]);
  s.t.frame();
  s.t.key('ArrowDown');
  expect(s.t.input.focused).toBe(other);
  s.t.key(' ');
  s.t.key('ArrowUp');
  expect(s.t.input.focused).toBe(s.t.node);
  s.t.key('ArrowUp');
  expect(s.changes()).toEqual(['easy', 'hard', 'easy']);
  expect(s.t.key(' ')).toBe('used');
  expect(s.t.key('Enter')).toBe('pass');
});

it('needs something to choose', () => {
  const s = setup({ items: ITEMS.slice(1, 3) });
  expect(s.t.input.focus(s.t.node)).toBe(false);
});

it('scrolls what is around it to the choice', () => {
  const items = Array.from({ length: 9 }, (_, i) => ({ id: `${i}`, label: `Nr ${i}` }));
  const group = createNode(radioGroup, { items, defaultValue: '0' });
  const t = testControl(scrollBox, {}, { children: [group], rows: 3 });
  t.input.focus(group);
  t.frame();
  for (let i = 0; i < 5; i++) {
    t.key('ArrowDown');
    t.frame();
  }
  expect(group.rect.y).toBe(-3);
});

it('lights the entry under a pointer that rests while the group moves', () => {
  const s = setup();
  const lit = () => [0, 1, 2, 3].filter((y) => s.t.node.layer!.buffer.get(0, y)?.bg === toColor(defaultTheme.colors.hover));
  s.t.pointer('move', 1, 0);
  s.t.frame();
  expect(lit()).toEqual([0]);
  s.t.node.update({ items: [{ id: 'new', label: 'New', disabled: true }, ...ITEMS] });
  s.t.frame();
  expect(lit()).toEqual([]);
});

it('shows its choice when it gets the focus', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: `${i}`, label: `Nr ${i}` }));
  const group = createNode(radioGroup, { items, defaultValue: '9' });
  const t = testControl(scrollBox, {}, { children: [group], rows: 5 });
  t.input.focus(group);
  t.frame();
  expect(group.rect.y).toBeLessThanOrEqual(-5);
  expect(group.rect.y + 9).toBeGreaterThanOrEqual(0);
});
