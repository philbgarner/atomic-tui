import { describe, expect, it, vi } from 'vitest';
import { defaultTheme } from '../theme/theme';
import { LAYER_ORDER, type CommonProps, type NodeProps } from '../ui/control';
import { createNode, type UiNode } from '../ui/node';
import { testControl } from '../ui/testControl';
import { button } from './button';
import { list, listSelected } from './list';
import { selectedTab, tab, tabs, type TabProps, type TabsProps, type TabsStyle } from './tabs';
import { text } from './text';

const { colors } = defaultTheme;
const page = (id: string, label: string, children: UiNode[] = [], more: Partial<TabProps & CommonProps> = {}) => {
  const node = createNode(tab, { id, label, ...more });
  node.setChildren(children);
  return node;
};
function setup(props: NodeProps<TabsProps, TabsStyle> = {}, pages?: UiNode[]) {
  const onChange = vi.fn();
  const children = pages ?? [
    page('a', 'One', [createNode(text, { text: 'first page' })]),
    page('b', 'Two', [], { disabled: true }),
    page('c', 'Three', [createNode(text, { text: 'third' })]),
  ];
  const t = testControl(tabs, { onChange, ...props }, { children, cols: 24 });
  return { ...t, onChange, children, lines: () => t.text().split('\n').map((line) => line.trimEnd()) };
}

it('has headers over a line, and shows the selected page', () => {
  const t = setup();
  expect(t.lines().slice(0, 3)).toEqual([' One  Two  Three', '─────────────────', 'first page']);
  expect(t.children.map((child) => child.shown)).toEqual([true, false, false]);
  const look = (x: number) => [t.cell(x, 0)!.bg, t.cell(x, 0)!.fg];
  expect([look(1), look(6), look(11)]).toEqual([[colors.surfaceRaised, colors.title], [0, colors.disabled], [0, colors.textDim]]);
  t.pointer('move', 11, 0);
  t.input.focus(t.node);
  t.frame();
  expect([look(1), look(11)]).toEqual([[colors.accent, colors.accentText], [colors.hover, colors.textDim]]);
  t.pointer('move', 11, 2);
  t.frame();
  expect(look(11)[0]).toBe(0);
});

describe('choosing', () => {
  it('by a click, not on a disabled one or elsewhere', () => {
    const t = setup();
    for (const [x, y] of [[6, 0], [1, 0], [12, 1], [12, 2]]) t.click(x, y);
    expect(t.onChange).not.toHaveBeenCalled();
    t.click(12, 0);
    t.frame();
    expect([t.onChange.mock.calls, selectedTab(t.node), t.lines()[2]]).toEqual([[['c']], 'c', 'third']);
  });

  it('by the arrows, which skip a disabled one and are left alone at the ends', () => {
    const t = setup();
    const key = (name: string) => t.node.def.onKey!(t.node.view, { key: name, code: name, repeat: false, shift: false, ctrl: false, alt: false, meta: false });
    expect(key('ArrowRight')).toBe(false); // not focused
    t.input.focus(t.node);
    expect([key('ArrowLeft'), key('ArrowRight'), key('ArrowRight'), key('ArrowLeft'), key('ArrowDown')]).toEqual([false, true, false, true, false]);
    expect(t.onChange.mock.calls.flat()).toEqual(['c', 'a']);
  });

  it('is not done by the arrows of a control inside', () => {
    const inner = createNode(button, { label: 'B' });
    const t = setup({}, [page('a', 'One', [inner]), page('b', 'Two')]);
    t.input.focus(inner);
    t.key('ArrowRight');
    expect(t.onChange).not.toHaveBeenCalled();
  });

  it('goes down into the page and back up to the headers', () => {
    const [a, b] = ['A', 'B'].map((label) => createNode(button, { label }));
    const t = setup({}, [page('a', 'One', [a, b]), page('b', 'Two')]);
    const above = createNode(button, { label: 'Above', at: 'top-right' });
    t.ui.root.setChildren([above, t.node]);
    t.node.update({ y: 1 });
    t.frame();
    t.input.focus(t.node);
    const seen = ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp'].map((key) => {
      t.key(key);
      return t.input.focused;
    });
    expect(seen).toEqual([a, b, a, t.node, above]);
    expect(t.onChange).not.toHaveBeenCalled();
  });

  it('is not done through something that floats over the headers', () => {
    const over = createNode({ name: 'over', layer: LAYER_ORDER.window }, { width: 24, height: 1, x: 0, y: 0 });
    const t = setup({}, [page('a', 'One', [over]), page('b', 'Two')]);
    t.click(7, 0);
    expect(t.onChange).not.toHaveBeenCalled();
  });

  it('is left to a host that holds the value', () => {
    const t = setup({ value: 'c' });
    t.click(1, 0);
    expect([t.onChange.mock.calls, selectedTab(t.node)]).toEqual([[['a']], 'c']);
    t.node.update({ value: 'gone' });
    expect(selectedTab(t.node)).toBe('a');
  });
});

it('keeps the state of a page that is not shown', () => {
  const items = [{ id: 'x' }, { id: 'y' }];
  const inner = createNode(list, { items });
  const t = setup({ defaultValue: 'a' }, [page('a', 'One', [inner]), page('b', 'Two')]);
  t.click(1, 3);
  t.click(7, 0);
  t.frame();
  expect(inner.shown).toBe(false);
  t.click(1, 0);
  t.frame();
  expect([inner.shown, listSelected(inner)?.id]).toEqual([true, 'y']);
});

it('draws the headers again when a page that is not shown changes', () => {
  const t = setup({ width: 24 });
  t.children[2].update({ id: 'c', label: 'Last' });
  t.frame();
  expect(t.lines()[0]).toBe(' One  Two  Last');
  t.node.setChildren([t.children[0], t.children[2], page('d', 'New')]);
  t.frame();
  expect(t.lines()[0]).toBe(' One  Last  New');
  t.children[2].update({ id: 'c', label: 'Last', hidden: true });
  t.frame();
  expect(t.lines()[0]).toBe(' One  New');
});

it('works without pages, and a page without tabs is a column', () => {
  const t = setup({}, []);
  expect([selectedTab(t.node), t.input.focus(t.node)]).toEqual([null, false]);
  const alone = testControl(tab, { id: 'x', label: 'X', padding: 1 }, { children: [createNode(text, { text: 'hi' })] });
  expect([alone.node.shown, alone.text().split('\n')[1].trimEnd()]).toEqual([true, ' hi']);
});

it('keeps its page when all of it is disabled', () => {
  const t = setup({}, [page('a', 'One', [], { disabled: true }), page('b', 'Two')]);
  expect(selectedTab(t.node)).toBe('b');
  t.node.update({ disabled: true });
  t.frame();
  expect(selectedTab(t.node)).toBe('b');
});
