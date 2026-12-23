import { describe, expect, it, vi } from 'vitest';
import type { NodeProps } from '../ui/control';
import { createNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { dropdown, type DropdownProps, type DropdownState, type DropdownStyle } from './dropdown';
import type { ListItem } from './list';
import { windowControl } from './window';

const ITEMS: ListItem[] = [{ id: 'a', label: 'Apple' }, { id: 'b', label: 'Bread', disabled: true }, { id: 'c', label: 'Cheese' }];

function setup(props: Partial<NodeProps<DropdownProps, DropdownStyle>> = {}, rows = 8) {
  const onChange = vi.fn();
  const given = { items: ITEMS, onChange, placeholder: 'Food', x: 0, y: 0, ...props };
  const t = testControl(dropdown, given, { rows });
  const frames = () => {
    t.frame();
    t.frame();
  };
  return {
    t,
    frames,
    onChange,
    isOpen: () => (t.node.view.state as DropdownState).open,
    lines: () => t.screen().split('\n'),
    set: (more: object) => t.node.update({ ...given, ...more }),
  };
}

it('opens at the choice, and closes with another', () => {
  const s = setup({ defaultValue: 'a' });
  expect(s.lines()[0]).toBe(' Apple  ▼');
  s.t.click(1, 0);
  s.frames();
  expect(s.lines().slice(0, 5)).toEqual([' Apple  ▼', '┌────────┐', '│ Apple  │', '│ Bread  │', '│ Cheese │']);
  s.t.click(3, 4);
  s.t.key('Enter');
  s.frames();
  expect(s.onChange.mock.calls).toEqual([['c']]);
  expect(s.lines().slice(0, 2)).toEqual([' Cheese ▼', '']);
  expect(s.t.input.hasKeyboard).toBe(false);
});

it('works with the keyboard and gives the focus back', () => {
  const s = setup();
  s.t.input.focus(s.t.node);
  s.t.key('Enter');
  s.frames();
  expect(s.t.input.modal?.def.name).toBe('popupPanel');
  s.t.key('ArrowDown');
  s.t.key('Enter');
  s.t.key('Enter');
  s.frames();
  expect(s.onChange.mock.calls).toEqual([['c']]);
  expect(s.t.input.focused).toBe(s.t.node);
  // Escape and a press outside change nothing.
  s.t.key(' ');
  s.frames();
  s.t.key('ArrowUp');
  s.t.key('Escape');
  s.frames();
  s.t.key(' ');
  s.frames();
  s.t.click(19, 7);
  s.frames();
  expect(s.isOpen()).toBe(false);
  expect(s.onChange).toHaveBeenCalledTimes(1);
  expect(s.t.input.focused).toBe(s.t.node);
});

it('opens upwards near the bottom, and scrolls many items', () => {
  const items = Array.from({ length: 20 }, (_, i) => ({ id: `${i}`, label: `Nr ${i}` }));
  const s = setup({ items, y: 7, maxRows: 3, defaultValue: '12' });
  s.t.click(1, 0);
  s.frames();
  expect(s.lines().slice(1)).toEqual(['', '┌───────┐', '│ Nr 10░│', '│ Nr 11█│', '│ Nr 12░│', '└───────┘', ' Nr 12  ▼'].map((l) => expect.stringContaining(l.slice(0, 7))));
});

describe('is closed for good', () => {
  it('when it is disabled or hidden', () => {
    for (const change of [{ disabled: true }, { hidden: true }]) {
      const s = setup();
      s.t.click(1, 0);
      s.frames();
      s.set(change);
      s.frames();
      expect(s.t.input.modal).toBeNull();
      s.set({});
      s.frames();
      s.frames();
      expect(s.isOpen()).toBe(false);
      expect(s.t.input.modal).toBeNull();
    }
  });
  it('when the window around it closes', () => {
    const node = createNode(dropdown, { items: ITEMS });
    const t = testControl(windowControl, { title: 'W', open: true, x: 0, y: 0 }, { children: [node], rows: 9, cols: 30 });
    for (let i = 0; i < 20; i++) t.frame();
    t.input.focus(node);
    t.key(' ');
    for (let i = 0; i < 3; i++) t.frame();
    expect(t.input.modal).not.toBeNull();
    t.node.update({ title: 'W', open: false, x: 0, y: 0 });
    t.frame();
    t.node.update({ title: 'W', open: true, x: 0, y: 0 });
    for (let i = 0; i < 30; i++) t.frame();
    expect(t.input.modal).toBeNull();
    expect((node.view.state as DropdownState).open).toBe(false);
  });
});

it('leaves the arrows to the focus while it is closed', () => {
  const s = setup();
  const below = createNode(button, { label: 'OK', x: 0, y: 2 });
  s.t.ui.root.setChildren([s.t.node, below]);
  s.t.frame();
  s.t.input.focus(s.t.node);
  s.t.key('ArrowDown');
  expect(s.t.input.focused).toBe(below);
});

it('does not open without items', () => {
  const s = setup({ items: [] });
  s.t.click(1, 0);
  s.frames();
  expect(s.t.input.modal).toBeNull();
});
